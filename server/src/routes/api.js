import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { q, tx } from '../db.js';
import { sign, requireUser, BLOCKED_MESSAGE } from '../auth.js';
import { purchasingPower, payInstallment } from '../lib/loans.js';
import { audit, post } from '../lib/ledger.js';
import { newCardNumber } from '../lib/cards.js';
import { DOCS, checkSignature, recordSignature, signedText, normName } from '../lib/agreement.js';
import { sendAgreementPdf } from '../lib/agreementPdf.js';
import { eligibility, quote, schedule, planAgreement, todayInGrenada, TERMS, CONVERT_DAYS } from '../lib/longplans.js';
import { getSettings, effectiveRate } from '../lib/settings.js';
import { AUTHORITY_TEXT, deductionAuthority, sendDeductionAuthorityPdf } from '../lib/payroll.js';
import { loadReceipt, sendReceiptPdf } from '../lib/receipt.js';

const r = Router();
const wrap = (fn) => (req, res, next) => fn(req, res).catch(next);
const fail = (status, message) => Object.assign(new Error(message), { status });

// Reference customers put on transfers so staff can match the money to them, e.g. TAM-0042.
export const payReference = (userId) => `TAM-${String(userId).padStart(4, '0')}`;

// ---- Login (phone + 4-digit passcode), with lockout after 5 wrong tries ----
const attempts = new Map(); // phone -> { count, until }

// Accept 473 000 0000, 1 473 000 0000 or +1 (473) 000-0000: keep the 10-digit number.
export const normalizePhone = (raw) => {
  const digits = String(raw || '').replace(/\D/g, '');
  return digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits;
};

r.post('/auth/login', wrap(async (req, res) => {
  const phone = normalizePhone(req.body.phone);
  const passcode = String(req.body.passcode || '');
  const a = attempts.get(phone);
  if (a?.until > Date.now()) {
    return res.status(429).json({ error: 'Too many tries. Wait 15 minutes.' });
  }
  const { rows: [user] } = await q('SELECT * FROM users WHERE phone=$1', [phone]);
  const ok = user && (await bcrypt.compare(passcode, user.passcode_hash));
  if (!ok) {
    const count = (a?.count || 0) + 1;
    attempts.set(phone, { count, until: count >= 5 ? Date.now() + 15 * 60e3 : 0 });
    return res.status(401).json({ error: 'Wrong phone number or passcode' });
  }
  attempts.delete(phone);
  if (user.passcode_must_change && user.passcode_reset_expires && new Date(user.passcode_reset_expires) < new Date()) {
    return res.status(401).json({ error: 'That temporary passcode has expired. Contact Tamarind for a new one.' });
  }
  if (user.status === 'blocked') return res.status(403).json({ error: BLOCKED_MESSAGE, blocked: true });
  await tx((c) => audit(c, `user:${user.id}`, 'login', { ip: req.ip }));
  res.json({ token: sign(user.id), name: user.full_name.split(' ')[0] });
}));

// Public: monthly plan terms, for the landing page calculator.
r.get('/plan-terms', wrap(async (_req, res) => {
  const s = await getSettings();
  res.json({ enabled: s.monthlyPlansEnabled, monthlyRatePct: effectiveRate(s), terms: TERMS, convertDays: CONVERT_DAYS });
}));

// Public: whether this server is a demo (shows demo logins and the store terminal).
// Also whether sign-up asks for a texted code (admin Settings).
r.get('/config', wrap(async (_req, res) => {
  const s = await getSettings();
  res.json({ demo: process.env.DEMO_MODE !== 'false', phoneCodes: !!s.phoneCodes, support: s.supportContact || '' });
}));

// Public: partner stores for the landing page (no login needed).
r.get('/stores', wrap(async (_req, res) => {
  const { rows } = await q('SELECT name, category, color FROM merchants WHERE active ORDER BY id');
  res.json(rows);
}));

r.use(requireUser);

// ---- Home screen summary ----
r.get('/me', wrap(async (req, res) => {
  const { rows: [u] } = await q(
    `SELECT u.*, e.name AS employer, COALESCE(e.active, false) AS employer_active FROM users u LEFT JOIN employers e ON e.id=u.employer_id WHERE u.id=$1`,
    [req.userId]
  );
  const power = await purchasingPower({ query: q }, req.userId);
  const { rows: docs } = await q('SELECT DISTINCT kind FROM id_documents WHERE user_id=$1', [req.userId]);
  const { rows: [card] } = await q('SELECT 1 FROM cards WHERE user_id=$1 LIMIT 1', [req.userId]);
  const verified = (u.status === 'approved' || u.status === 'frozen') && !!u.id_verified_at;
  const { rows: [terms] } = await q(
    `SELECT 1 FROM agreements WHERE user_id=$1 AND kind='account' AND version=$2 LIMIT 1`, [req.userId, DOCS.account.version]
  );
  const { rows: [due] } = await q(
    `SELECT COALESCE(SUM(i.amount_cents) FILTER (WHERE i.status='late' OR date_trunc('month', i.due_date) = date_trunc('month', CURRENT_DATE)),0)::int AS this_month,
            COUNT(*) FILTER (WHERE i.status='late')::int AS late,
            COUNT(*) FILTER (WHERE i.amount_cents > 0)::int AS open
       FROM installments i JOIN plans p ON p.id=i.plan_id
      WHERE p.user_id=$1 AND i.status<>'paid'`, [req.userId]
  );
  const { rows: [owed] } = await q(
    `SELECT COALESCE(SUM(credit_cents) - SUM(debit_cents), 0)::int AS owed FROM ledger_entries WHERE account=$1`, [`payable:user:${req.userId}`]
  );
  res.json({
    name: u.full_name,
    firstName: u.full_name.split(' ')[0],
    phone: u.phone,
    email: u.email,
    status: u.status,
    // Money figures only once the ID has been verified and the account approved.
    limit: verified ? u.credit_limit_cents : null,
    power: verified ? power : null,
    hasCard: !!card,
    idVerified: verified,
    // False when the current Account Terms aren't signed yet (e.g. after the terms change).
    termsSigned: !!terms,
    owedToYou: owed.owed, // refunds of payments already made, which Tamarind still has to pay back
    // True after staff reset the passcode: the customer must choose a new one first.
    mustChangePasscode: u.passcode_must_change,
    dueThisMonth: due.this_month,
    lateCount: due.late,
    employer: u.employer || u.employer_other,
    salaryDeduction: u.salary_deduction,
    salaryDeductionSince: u.salary_deduction ? u.salary_deduction_since : null,
    // Salary deduction is possible when the customer works for a partner employer.
    canSalaryDeduct: !!u.employer_id && u.employer_active,
    owesAnything: due.open > 0,
    appliedAt: u.created_at,
    idPhotos: docs.map((d) => d.kind),
    idReviewNote: u.id_review_note,
  });
}));

r.get('/merchants', wrap(async (_req, res) => {
  const { rows } = await q('SELECT id, name, category, offer, color FROM merchants WHERE active ORDER BY id');
  res.json(rows);
}));

// ---- Card ----
r.get('/card', wrap(async (req, res) => {
  const { rows: [c] } = await q('SELECT * FROM cards WHERE user_id=$1 ORDER BY id DESC LIMIT 1', [req.userId]);
  if (!c) return res.status(404).json({ error: 'No card yet' });
  const reveal = req.query.reveal === '1';
  res.json({
    last4: c.number.slice(-4),
    number: reveal ? c.number : null,
    expiry: reveal ? c.expiry : null,
    cvv: reveal ? c.cvv : null,
    status: c.status,
    frozenReason: c.frozen_reason,
  });
}));

// ---- Agreements ----
// kind=card: the Cardholder Agreement, signed before the card is issued.
// kind=account: the Account Terms, signed at sign-up (and again whenever the terms change).
const kindOf = (k) => (k === 'account' ? 'account' : 'card');

r.get('/agreement', wrap(async (req, res) => {
  const kind = kindOf(req.query.kind);
  const d = DOCS[kind];
  const { rows: [a] } = await q(
    'SELECT version, accepted_at, signature FROM agreements WHERE user_id=$1 AND kind=$2 ORDER BY id DESC LIMIT 1', [req.userId, kind]
  );
  res.json({ ...d.doc, kind, sha256: d.hash, accepted: a && a.version === d.version ? a : null });
}));

r.post('/agreement/accept', wrap(async (req, res) => {
  const kind = kindOf(req.body?.kind);
  await tx(async (c) => {
    const { rows: [u] } = await c.query('SELECT * FROM users WHERE id=$1 FOR UPDATE', [req.userId]);
    if (kind === 'card' && (u.status !== 'approved' || !u.id_verified_at)) {
      throw Object.assign(new Error('Your ID must be verified before you can get a card'), { status: 403 });
    }
    checkSignature(kind, req.body, u.full_name);
    await recordSignature(c, { userId: u.id, kind, signature: req.body.signature, req });
    if (kind === 'card') {
      const { rows: [card] } = await c.query('SELECT id FROM cards WHERE user_id=$1', [u.id]);
      if (!card) {
        const n = newCardNumber();
        await c.query('INSERT INTO cards (user_id, number, expiry, cvv) VALUES ($1,$2,$3,$4)', [u.id, n.number, n.expiry, n.cvv]);
      }
      await audit(c, `user:${u.id}`, 'agreement_accepted', { userId: u.id, version: DOCS.card.version });
    } else {
      await audit(c, `user:${u.id}`, 'terms_accepted', { userId: u.id, version: DOCS.account.version });
    }
  });
  res.json({ ok: true });
}));

// The customer's own signed agreements: list, and a PDF copy of each.
r.get('/me/agreements', wrap(async (req, res) => {
  const { rows } = await q(
    'SELECT id, kind, version, signature, accepted_at FROM agreements WHERE user_id=$1 ORDER BY id DESC', [req.userId]
  );
  res.json(rows.map((a) => ({ ...a, title: DOCS[a.kind]?.title || (a.kind === 'plan' ? 'Monthly Plan Agreement' : 'Agreement') })));
}));

r.get('/me/agreements/:id', wrap(async (req, res) => {
  const { rows: [a] } = await q('SELECT * FROM agreements WHERE id=$1 AND user_id=$2', [Number(req.params.id), req.userId]);
  if (!a) return res.status(404).json({ error: 'Agreement not found' });
  const { doc, verified } = signedText(a);
  res.json({ id: a.id, kind: a.kind, version: a.version, signature: a.signature, accepted_at: a.accepted_at, sha256: a.text_sha256, doc, verified });
}));

r.get('/me/agreements/:id/pdf', wrap(async (req, res) => {
  const { rows: [a] } = await q('SELECT * FROM agreements WHERE id=$1 AND user_id=$2', [Number(req.params.id), req.userId]);
  if (!a) return res.status(404).json({ error: 'Agreement not found' });
  const { rows: [user] } = await q('SELECT full_name, phone FROM users WHERE id=$1', [req.userId]);
  sendAgreementPdf(res, { row: a, ...signedText(a), user });
}));

r.post('/card/freeze', wrap(async (req, res) => {
  const freeze = !!req.body.frozen;
  const { rows: [c] } = await q('SELECT * FROM cards WHERE user_id=$1 ORDER BY id DESC LIMIT 1', [req.userId]);
  if (!c) return res.status(404).json({ error: 'No card yet' });
  if (!freeze && c.frozen_reason === 'late_payment') {
    return res.status(400).json({ error: 'Pay your overdue payment to unlock your card' });
  }
  await tx(async (cl) => {
    await cl.query('UPDATE cards SET status=$2, frozen_reason=$3 WHERE id=$1',
      [c.id, freeze ? 'frozen' : 'active', freeze ? 'user' : null]);
    await audit(cl, `user:${req.userId}`, freeze ? 'card_frozen' : 'card_unfrozen', { cardId: c.id });
  });
  res.json({ ok: true });
}));

r.get('/transactions', wrap(async (req, res) => {
  const { rows } = await q(
    `SELECT a.id, a.amount_cents, a.approved, a.decline_reason, a.created_at, a.plan_id,
            m.name AS merchant, m.color,
            (SELECT COUNT(*)::int FROM installments i WHERE i.plan_id=a.plan_id AND i.status<>'paid') AS payments_left
       FROM authorizations a LEFT JOIN merchants m ON m.id=a.merchant_id
      WHERE a.user_id=$1 ORDER BY a.created_at DESC, a.id DESC LIMIT 50`, [req.userId]
  );
  res.json(rows);
}));

// ---- Plans & payments ----
r.get('/plans', wrap(async (req, res) => {
  const settings = await getSettings();
  const { rows: plans } = await q(
    `SELECT p.*, m.name AS merchant, m.color FROM plans p JOIN merchants m ON m.id=p.merchant_id
      WHERE p.user_id=$1 ORDER BY p.created_at DESC, p.id DESC`, [req.userId]
  );
  const { rows: inst } = await q(
    `SELECT i.*, r.status AS report_status, r.note AS report_note
       FROM installments i JOIN plans p ON p.id=i.plan_id
       LEFT JOIN LATERAL (SELECT status, note FROM payment_reports pr WHERE pr.installment_id=i.id ORDER BY pr.id DESC LIMIT 1) r ON true
      WHERE p.user_id=$1 ORDER BY i.due_date, i.seq`, [req.userId]
  );
  res.json(plans.map((p) => {
    const items = inst.filter((i) => i.plan_id === p.id);
    const paid = items.filter((i) => i.status === 'paid').length;
    return {
      id: p.id,
      merchant: p.merchant,
      color: p.color,
      amount: p.amount_cents,
      downPayment: p.down_payment_cents,
      refunded: p.refunded_cents,                 // returned to the store
      autopay: p.autopay,
      status: p.status,
      termMonths: p.term_months,                  // null for Pay in 4
      interest: p.interest_cents,
      canExtend: eligibility({ ...p, installments: items }, settings).eligible,
      createdAt: p.created_at,
      totalPayments: items.length + 1,            // + the down payment
      paidPayments: paid + 1,
      remaining: items.filter((i) => i.status !== 'paid').reduce((s, i) => s + i.amount_cents, 0),
      installments: items.map((i) => ({
        id: i.id, seq: i.seq, dueDate: i.due_date, amount: i.amount_cents, status: i.status, paidAt: i.paid_at, paidVia: i.paid_via,
        // The customer's latest "I've paid": pending (waiting for staff) or rejected (with the reason).
        report: i.status !== 'paid' && i.report_status && i.report_status !== 'confirmed' ? { status: i.report_status, note: i.report_note } : null,
      })),
    };
  }));
}));

// ---- Switch a Pay in 4 purchase to monthly payments (3 to 24 months, with interest) ----
async function loadPlan(client, planId, userId, lock = false) {
  const { rows: [plan] } = await client.query(
    `SELECT p.*, m.name AS merchant FROM plans p JOIN merchants m ON m.id=p.merchant_id
      WHERE p.id=$1 AND p.user_id=$2 ${lock ? 'FOR UPDATE OF p' : ''}`, [planId, userId]
  );
  if (!plan) throw Object.assign(new Error('Plan not found'), { status: 404 });
  const { rows: installments } = await client.query('SELECT * FROM installments WHERE plan_id=$1 ORDER BY seq', [plan.id]);
  return { ...plan, installments };
}
const financed = (plan) => plan.installments.filter((i) => i.status !== 'paid').reduce((s, i) => s + i.amount_cents, 0);

function offer(plan, months, settings) {
  const e = eligibility(plan, settings);
  if (!e.eligible) throw Object.assign(new Error(e.reason), { status: 400 });
  if (!e.terms.some((t) => t.months === months)) throw Object.assign(new Error('That plan length is not available for this purchase'), { status: 400 });
  const q = quote(financed(plan), months, effectiveRate(settings));
  const rows = schedule(q, todayInGrenada());
  return { q, rows, ...planAgreement({ plan, merchant: plan.merchant, q, rows }) };
}

r.get('/plans/:id/extend', wrap(async (req, res) => {
  const plan = await loadPlan({ query: q }, Number(req.params.id), req.userId);
  const settings = await getSettings();
  const e = eligibility(plan, settings);
  if (!e.eligible) return res.json({ eligible: false, reason: e.reason });
  const start = todayInGrenada();
  res.json({
    eligible: true,
    financedCents: financed(plan),
    options: e.terms.map((t) => {
      const qt = quote(financed(plan), t.months, effectiveRate(settings));
      const rows = schedule(qt, start);
      return { ...qt, firstDue: rows[0].dueDate, lastDue: rows[rows.length - 1].dueDate };
    }),
  });
}));

r.get('/plans/:id/extend/:months', wrap(async (req, res) => {
  const plan = await loadPlan({ query: q }, Number(req.params.id), req.userId);
  const { q: qt, rows, doc, hash } = offer(plan, Number(req.params.months), await getSettings());
  res.json({ ...doc, sha256: hash, quote: qt, schedule: rows });
}));

r.post('/plans/:id/extend', wrap(async (req, res) => {
  const months = Number(req.body?.months);
  await tx(async (c) => {
    const plan = await loadPlan(c, Number(req.params.id), req.userId, true);
    const { rows: [u] } = await c.query('SELECT full_name FROM users WHERE id=$1', [req.userId]);
    const { q: qt, rows, doc, hash } = offer(plan, months, await getSettings(c));
    if (req.body.sha256 !== hash) throw Object.assign(new Error('The plan details changed. Please review them again.'), { status: 409 });
    if (!req.body.read) throw Object.assign(new Error('Please read the whole agreement first'), { status: 400 });
    if (normName(req.body.signature) !== normName(u.full_name)) {
      throw Object.assign(new Error(`Type your full name exactly as: ${u.full_name}`), { status: 400 });
    }
    // Interest counts toward what they owe, so it has to fit in the available limit.
    const power = await purchasingPower(c, req.userId);
    if (qt.interestCents > power) {
      throw Object.assign(new Error('Your available limit is too low to cover the interest on this plan'), { status: 400 });
    }
    const agreementId = await recordSignature(c, { userId: req.userId, kind: 'plan', signature: req.body.signature, req, doc });
    await c.query('DELETE FROM installments WHERE plan_id=$1', [plan.id]); // none are paid yet (checked above)
    for (const r0 of rows) {
      await c.query('INSERT INTO installments (plan_id, seq, due_date, amount_cents) VALUES ($1,$2,$3,$4)', [plan.id, r0.seq, r0.dueDate, r0.amount]);
    }
    await c.query(
      `UPDATE plans SET installments=$2, term_months=$2, interest_cents=$3, monthly_rate_pct=$4, converted_at=now(), plan_agreement_id=$5 WHERE id=$1`,
      [plan.id, months, qt.interestCents, qt.ratePct, agreementId]
    );
    if (qt.interestCents > 0) {
      await post(c, [
        { account: `receivable:user:${req.userId}`, debit: qt.interestCents },
        { account: 'revenue:interest', credit: qt.interestCents },
      ], { refType: 'plan', refId: plan.id, memo: `Interest, ${months}-month plan` });
    }
    await audit(c, `user:${req.userId}`, 'plan_extended', { userId: req.userId, planId: plan.id, months, interestCents: qt.interestCents });
  });
  res.json({ ok: true });
}));

// ---- Change passcode (also used after staff reset it) ----
export const weakPasscode = (p) => /^(\d)\1{3}$/.test(p) || ['1234', '4321', '0123', '9876'].includes(p);

r.post('/me/passcode', wrap(async (req, res) => {
  const current = String(req.body.current || '');
  const next = String(req.body.next || '');
  if (!/^\d{4}$/.test(next)) throw fail(400, 'Choose a 4-digit passcode');
  if (weakPasscode(next)) throw fail(400, 'That passcode is too easy to guess. Try another.');
  if (next === current) throw fail(400, 'Choose a different passcode from the one you have now');
  const { rows: [u] } = await q('SELECT passcode_hash FROM users WHERE id=$1', [req.userId]);
  if (!(await bcrypt.compare(current, u.passcode_hash))) throw fail(400, 'Your current passcode is wrong');
  const hash = await bcrypt.hash(next, 10);
  await tx(async (c) => {
    await c.query('UPDATE users SET passcode_hash=$2, passcode_must_change=false, passcode_reset_expires=NULL WHERE id=$1', [req.userId, hash]);
    await audit(c, `user:${req.userId}`, 'passcode_changed', { userId: req.userId });
  });
  res.json({ ok: true });
}));

// ---- Paying ----
// How to pay Tamarind (set in admin Settings), and the reference that matches a payment to this customer.
r.get('/pay-info', wrap(async (req, res) => {
  const s = await getSettings();
  const { rows: [u] } = await q('SELECT salary_deduction FROM users WHERE id=$1', [req.userId]);
  res.json({
    bank: s.payBank || '', inPerson: s.payInPerson || '', reference: payReference(req.userId),
    salaryDeduction: u.salary_deduction, demo: process.env.DEMO_MODE !== 'false',
  });
}));

// The customer paid by bank transfer or in person: staff confirm it once the money is in.
r.post('/installments/:id/report', wrap(async (req, res) => {
  const method = ['bank_transfer', 'in_person', 'other'].includes(req.body.method) ? req.body.method : null;
  if (!method) throw fail(400, 'Choose how you paid');
  const reference = String(req.body.reference || '').trim().slice(0, 80) || null;
  await tx(async (c) => {
    const { rows: [i] } = await c.query(
      `SELECT i.id, i.amount_cents, i.status FROM installments i JOIN plans p ON p.id=i.plan_id
        WHERE i.id=$1 AND p.user_id=$2 FOR UPDATE OF i`, [Number(req.params.id), req.userId]
    );
    if (!i) throw fail(404, 'Payment not found');
    if (i.status === 'paid') throw fail(400, 'This payment is already paid');
    const { rows: [open] } = await c.query(`SELECT 1 FROM payment_reports WHERE installment_id=$1 AND status='pending'`, [i.id]);
    if (open) throw fail(400, "You've already told us about this payment. We'll confirm it soon.");
    await c.query(
      `INSERT INTO payment_reports (user_id, installment_id, amount_cents, method, reference) VALUES ($1,$2,$3,$4,$5)`,
      [req.userId, i.id, i.amount_cents, method, reference]
    );
    await audit(c, `user:${req.userId}`, 'payment_reported', { userId: req.userId, installmentId: i.id, amountCents: i.amount_cents, method });
  });
  res.json({ ok: true });
}));

// Receipt for a payment, as a PDF.
r.get('/installments/:id/receipt.pdf', wrap(async (req, res) => {
  sendReceiptPdf(res, await loadReceipt(Number(req.params.id), req.userId));
}));

// ---- Salary deduction ----
// The wording the customer signs to turn it on.
r.get('/me/salary-deduction', wrap(async (req, res) => {
  const { rows: [u] } = await q(
    `SELECT u.full_name, e.name AS employer FROM users u LEFT JOIN employers e ON e.id=u.employer_id AND e.active WHERE u.id=$1`, [req.userId]
  );
  if (!u.employer) throw fail(400, 'Salary deduction is only for people who work for a Tamarind partner employer');
  res.json({ employer: u.employer, name: u.full_name, text: AUTHORITY_TEXT({ full_name: u.full_name, employer: u.employer }) });
}));

// Turn it on (signed by typing your full name) or off. It can only be turned off once nothing is owed,
// because the authority lasts until everything is paid (Cardholder Agreement, section 7).
r.put('/me/salary-deduction', wrap(async (req, res) => {
  const on = req.body.on === true;
  await tx(async (c) => {
    const { rows: [u] } = await c.query(
      `SELECT u.id, u.full_name, u.salary_deduction, e.id AS employer_id FROM users u
         LEFT JOIN employers e ON e.id=u.employer_id AND e.active WHERE u.id=$1 FOR UPDATE OF u`, [req.userId]
    );
    if (on === u.salary_deduction) return;
    if (on) {
      if (!u.employer_id) throw fail(400, 'Salary deduction is only for people who work for a Tamarind partner employer');
      if (normName(req.body.signature) !== normName(u.full_name)) throw fail(400, `Type your full name exactly as: ${u.full_name}`);
      await c.query(
        `UPDATE users SET salary_deduction=true, salary_deduction_since=now(), salary_deduction_signature=$2, salary_deduction_ip=$3 WHERE id=$1`,
        [u.id, String(req.body.signature).trim().replace(/\s+/g, ' '), req.ip]
      );
    } else {
      const { rows: [open] } = await c.query(
        `SELECT 1 FROM installments i JOIN plans p ON p.id=i.plan_id WHERE p.user_id=$1 AND i.status<>'paid' AND i.amount_cents > 0 LIMIT 1`, [u.id]
      );
      if (open) throw fail(400, 'It stays on until your payments are done, as your agreement says. If you have left your job, contact Tamarind.');
      await c.query('UPDATE users SET salary_deduction=false WHERE id=$1', [u.id]);
    }
    await audit(c, `user:${u.id}`, on ? 'salary_deduction_on' : 'salary_deduction_off', { userId: u.id });
  });
  res.json({ ok: true });
}));

r.get('/me/salary-deduction.pdf', wrap(async (req, res) => {
  sendDeductionAuthorityPdf(res, await deductionAuthority(req.userId));
}));

// DEMO ONLY: pay instantly without any money moving. On a live server payments are confirmed by staff.
r.post('/installments/:id/pay', wrap(async (req, res) => {
  if (process.env.DEMO_MODE === 'false') throw fail(403, 'Tell us how you paid and we will confirm it.');
  const result = await tx((c) => payInstallment(c, { installmentId: Number(req.params.id), userId: req.userId }));
  res.json(result);
}));

export default r;
