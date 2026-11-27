// Admin portal API: staff approve customers, set limits and chase late payments.
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { q, tx } from '../db.js';
import { signAdmin, requireAdmin, ownerOnly } from '../auth.js';
import { payInstallment, refundPlan } from '../lib/loans.js';
import { audit, post } from '../lib/ledger.js';
import { filePath, removeFile } from '../lib/documents.js';
import { DOCS, signedText } from '../lib/agreement.js';
import { sendAgreementPdf } from '../lib/agreementPdf.js';
import { LIMITS, getSettings } from '../lib/settings.js';
import partners from './partners.js';
import staff from './staff.js';
import { loadReceipt, sendReceiptPdf } from '../lib/receipt.js';
import { randomInt } from 'node:crypto';
import { weakPasscode } from './api.js';

const r = Router();
const wrap = (fn) => (req, res, next) => fn(req, res).catch(next);
const fail = (status, message) => Object.assign(new Error(message), { status });

// ---- Login (email + password), lockout after 5 wrong tries ----
const attempts = new Map();

r.post('/login', wrap(async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  const a = attempts.get(email);
  if (a?.until > Date.now()) return res.status(429).json({ error: 'Too many tries. Wait 15 minutes.' });

  const { rows: [admin] } = await q('SELECT * FROM admins WHERE email=$1', [email]);
  const ok = admin && (await bcrypt.compare(password, admin.password_hash));
  if (!ok) {
    const count = (a?.count || 0) + 1;
    attempts.set(email, { count, until: count >= 5 ? Date.now() + 15 * 60e3 : 0 });
    return res.status(401).json({ error: 'Wrong email or password' });
  }
  attempts.delete(email);
  if (!admin.active) return res.status(403).json({ error: 'This login is turned off. Ask an owner to turn it back on.' });
  await tx(async (c) => {
    await c.query('UPDATE admins SET last_login_at=now() WHERE id=$1', [admin.id]);
    await audit(c, `admin:${admin.id}`, 'admin_login', { ip: req.ip });
  });
  res.json({ token: signAdmin(admin.id), name: admin.name, role: admin.role });
}));

r.use(requireAdmin);
const actor = (req) => `admin:${req.adminId}`;
// View-only logins can look at everything but change nothing (except their own password).
r.use((req, res, next) => {
  if (req.method === 'GET' || req.adminRole !== 'viewer' || req.path === '/me/password') return next();
  res.status(403).json({ error: 'Your login can only view. Ask an owner if something needs changing.' });
});
r.use(staff); // staff logins and your own password
r.use(partners); // stores, employers, payroll deductions, text/email check

r.get('/me', wrap(async (req, res) => {
  const { rows: [a] } = await q('SELECT id, name, email, role FROM admins WHERE id=$1', [req.adminId]);
  if (!a) throw fail(401, 'Please log in again');
  res.json(a);
}));

// ---- Overview numbers ----
r.get('/overview', wrap(async (_req, res) => {
  const { rows: [c] } = await q(
    `SELECT COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE status='pending')::int AS pending,
            COUNT(*) FILTER (WHERE status='approved')::int AS approved,
            COUNT(*) FILTER (WHERE status='frozen')::int AS frozen,
            COUNT(*) FILTER (WHERE status='blocked')::int AS blocked,
            COUNT(*) FILTER (WHERE status IN ('approved','frozen') AND id_verified_at IS NULL)::int AS id_needed
       FROM users`
  );
  const { rows: [m] } = await q(
    `SELECT COALESCE(SUM(amount_cents) FILTER (WHERE status<>'paid'),0)::int AS outstanding,
            COALESCE(SUM(amount_cents) FILTER (WHERE status='late'),0)::int AS overdue,
            COUNT(*) FILTER (WHERE status='late')::int AS overdue_count,
            COALESCE(SUM(amount_cents) FILTER (WHERE status='paid' AND paid_at >= date_trunc('month', now())),0)::int AS collected_month
       FROM installments`
  );
  const { rows: [p] } = await q(
    `SELECT COUNT(*)::int AS plans,
            COALESCE(SUM(amount_cents),0)::int AS lent,
            COALESCE(SUM(merchant_fee_cents),0)::int AS fees
       FROM plans`
  );
  const { rows: activity } = await q(
    `SELECT a.id, a.actor, a.action, a.details, a.created_at,
            COALESCE(u.full_name, pu.full_name, iu.full_name) AS customer
       FROM audit_log a
       LEFT JOIN users u ON u.id = (a.details->>'userId')::int
       LEFT JOIN plans p ON p.id = (a.details->>'planId')::int
       LEFT JOIN users pu ON pu.id = p.user_id
       LEFT JOIN installments i ON i.id = (a.details->>'installmentId')::int
       LEFT JOIN plans ip ON ip.id = i.plan_id
       LEFT JOIN users iu ON iu.id = ip.user_id
      WHERE a.action NOT IN ('login', 'admin_login', 'store_login', 'employer_login', 'id_photo_viewed', 'agreement_viewed', 'payroll_list_downloaded')
      ORDER BY a.id DESC LIMIT 12`
  );
  const { rows: [pr] } = await q(`SELECT COUNT(*)::int AS n FROM payment_reports WHERE status='pending'`);
  const { rows: employerChecks } = await q(
    `SELECT e.id, e.name, COUNT(*)::int AS n, SUM(er.amount_cents)::int AS amount_cents
       FROM employer_remittances er JOIN employers e ON e.id=er.employer_id
      WHERE er.status='pending' GROUP BY e.id ORDER BY e.name`
  );
  res.json({
    paymentsToCheck: pr.n,
    employerPaymentsToCheck: employerChecks,
    customers: c,
    outstanding: m.outstanding,
    overdue: m.overdue,
    overdueCount: m.overdue_count,
    collectedThisMonth: m.collected_month,
    plans: p.plans,
    lent: p.lent,
    fees: p.fees,
    activity,
  });
}));

// ---- Customers ----
r.get('/customers', wrap(async (req, res) => {
  const status = ['pending', 'approved', 'frozen', 'closed', 'blocked', 'id_needed'].includes(req.query.status) ? req.query.status : null;
  const search = String(req.query.q || '').trim();
  const { rows } = await q(
    `SELECT u.id, u.full_name, u.phone, u.email, u.status, u.credit_limit_cents, u.salary_deduction, u.created_at,
            (u.status IN ('approved','frozen') AND u.id_verified_at IS NULL) AS id_needed,
            COALESCE(e.name, u.employer_other) AS employer,
            COALESCE(SUM(i.amount_cents) FILTER (WHERE i.status<>'paid'),0)::int AS owed,
            COALESCE(SUM(i.amount_cents) FILTER (WHERE i.status='late'),0)::int AS overdue
       FROM users u
       LEFT JOIN employers e ON e.id=u.employer_id
       LEFT JOIN plans p ON p.user_id=u.id
       LEFT JOIN installments i ON i.plan_id=p.id
      WHERE ($1::text IS NULL OR u.status=$1
             OR ($1 = 'id_needed' AND u.status IN ('approved','frozen') AND u.id_verified_at IS NULL))
        AND ($2 = '' OR u.full_name ILIKE '%' || $2 || '%' OR u.phone LIKE '%' || $2 || '%')
      GROUP BY u.id, e.name, u.employer_other
      ORDER BY (u.status='pending') DESC, (u.status IN ('approved','frozen') AND u.id_verified_at IS NULL) DESC, u.created_at DESC`,
    [status, search]
  );
  res.json(rows);
}));

r.get('/customers/:id', wrap(async (req, res) => {
  const id = Number(req.params.id);
  const { rows: [u] } = await q(
    `SELECT u.id, u.full_name, u.phone, u.email, u.status, u.credit_limit_cents, u.salary_deduction, u.salary_deduction_since, u.created_at,
            COALESCE(e.name, u.employer_other) AS employer, (u.employer_id IS NOT NULL) AS partner_employer,
            u.date_of_birth, date_part('year', age(u.date_of_birth))::int AS age, u.parish, u.id_type,
            CASE WHEN u.id_number IS NULL THEN NULL ELSE '•••• ' || RIGHT(u.id_number, 4) END AS id_masked,
            u.monthly_income_cents, u.agreed_terms_at, u.id_review_note, u.id_verified_at,
            u.blocked_reason, u.blocked_at
       FROM users u LEFT JOIN employers e ON e.id=u.employer_id WHERE u.id=$1`, [id]
  );
  if (!u) throw fail(404, 'Customer not found');
  const { rows: [card] } = await q(
    'SELECT id, RIGHT(number,4) AS last4, status, frozen_reason FROM cards WHERE user_id=$1 ORDER BY id DESC LIMIT 1', [id]
  );
  const { rows: plans } = await q(
    `SELECT p.id, p.amount_cents, p.down_payment_cents, p.status, p.created_at, p.term_months, p.interest_cents, p.plan_agreement_id, p.refunded_cents, m.name AS merchant, m.color
       FROM plans p JOIN merchants m ON m.id=p.merchant_id WHERE p.user_id=$1 ORDER BY p.id DESC`, [id]
  );
  const { rows: inst } = await q(
    `SELECT i.id, i.plan_id, i.seq, i.due_date, i.amount_cents, i.status, i.paid_at, i.paid_via
       FROM installments i JOIN plans p ON p.id=i.plan_id WHERE p.user_id=$1 ORDER BY i.due_date, i.seq`, [id]
  );
  const { rows: documents } = await q(
    `SELECT id, kind, mime, bytes, created_at,
            ROW_NUMBER() OVER (PARTITION BY kind ORDER BY id DESC) = 1 AS latest
       FROM id_documents WHERE user_id=$1 ORDER BY kind, id DESC`, [id]
  );
  const { rows: agreements } = await q(
    'SELECT id, kind, version, text_sha256, signature, ip, accepted_at FROM agreements WHERE user_id=$1 ORDER BY id DESC', [id]
  );
  const { rows: notes } = await q(
    `SELECT n.id, n.body, n.created_at, a.name AS author
       FROM customer_notes n LEFT JOIN admins a ON a.id=n.admin_id
      WHERE n.user_id=$1 ORDER BY n.id DESC`, [id]
  );
  // Money Tamarind owes this customer (refunds of payments they had already made).
  const { rows: [due] } = await q(
    `SELECT COALESCE(SUM(credit_cents) - SUM(debit_cents), 0)::int AS owed FROM ledger_entries WHERE account=$1`, [`payable:user:${id}`]
  );
  res.json({
    ...u,
    owed_to_customer: due.owed,
    card: card || null,
    owed: inst.filter((i) => i.status !== 'paid').reduce((s, i) => s + i.amount_cents, 0),
    plans: plans.map((p) => ({ ...p, installments: inst.filter((i) => i.plan_id === p.id) })),
    documents,
    agreements: agreements.map((a) => ({ ...a, title: DOCS[a.kind]?.title || (a.kind === 'plan' ? 'Monthly Plan Agreement' : 'Agreement'), current: DOCS[a.kind]?.version === a.version })),
    notes,
    // Deleting is only for people who never borrowed or signed for a card. Everyone else gets blocked.
    canDelete: plans.length === 0 && !agreements.some((a) => a.kind === 'card'),
  });
}));

const toCents = (v) => {
  const cents = Math.round(Number(v) * 100);
  if (!Number.isFinite(cents) || cents < 0 || cents > 10_000_000) throw fail(400, 'Enter a limit between EC$0 and EC$100,000');
  return cents;
};

// Approve: verify the ID and set a limit. The customer then signs the agreement to get their card.
// Also used to verify the ID of an account that was approved before ID checks (limit optional).
r.post('/customers/:id/approve', wrap(async (req, res) => {
  const id = Number(req.params.id);
  await tx(async (c) => {
    const { rows: [u] } = await c.query('SELECT status, id_verified_at, credit_limit_cents FROM users WHERE id=$1 FOR UPDATE', [id]);
    if (!u) throw fail(404, 'Customer not found');
    if (u.status === 'closed') throw fail(400, 'This application was declined');
    if (u.status === 'blocked') throw fail(400, 'Unblock the account first');
    if (u.status !== 'pending' && u.id_verified_at) throw fail(400, 'This customer is already verified');
    const existing = u.status !== 'pending';
    const limit = existing && req.body.limit === undefined ? u.credit_limit_cents : toCents(req.body.limit);
    if (limit < 1000) throw fail(400, 'Set a limit of at least EC$10');
    // Proof of ID is required before anyone can spend.
    const { rows: kinds } = await c.query('SELECT DISTINCT kind FROM id_documents WHERE user_id=$1', [id]);
    const have = kinds.map((k) => k.kind);
    if (!have.includes('id_front') || !have.includes('selfie')) {
      throw fail(400, 'This customer has not uploaded their ID photo and selfie yet');
    }
    // The card itself is issued when the customer signs the cardholder agreement in the app.
    if (existing) {
      // Keep the current status (a frozen account stays frozen).
      await c.query('UPDATE users SET credit_limit_cents=$2, id_review_note=NULL, id_verified_at=now() WHERE id=$1', [id, limit]);
      await audit(c, actor(req), 'id_verified', { userId: id, limitCents: limit });
    } else {
      await c.query(`UPDATE users SET status='approved', credit_limit_cents=$2, id_review_note=NULL, id_verified_at=now() WHERE id=$1`, [id, limit]);
      await audit(c, actor(req), 'customer_approved', { userId: id, limitCents: limit });
    }
  });
  res.json({ ok: true });
}));

// Ask the customer to take new photos (blurry, doesn't match, expired ID...).
r.post('/customers/:id/request-photos', wrap(async (req, res) => {
  const id = Number(req.params.id);
  const reason = String(req.body.reason || '').trim().slice(0, 300);
  if (!reason) throw fail(400, 'Tell the customer what to fix');
  await tx(async (c) => {
    const { rowCount } = await c.query(`UPDATE users SET id_review_note=$2
        WHERE id=$1 AND (status='pending' OR (status IN ('approved','frozen') AND id_verified_at IS NULL))`, [id, reason]);
    if (!rowCount) throw fail(400, 'Only customers whose ID is not verified yet can be sent back');
    await audit(c, actor(req), 'id_photos_requested', { userId: id, reason });
  });
  res.json({ ok: true });
}));

// Stream one ID photo to an admin. Never cached by the browser or proxies.
r.get('/documents/:docId', wrap(async (req, res) => {
  const { rows: [d] } = await q('SELECT * FROM id_documents WHERE id=$1', [Number(req.params.docId)]);
  if (!d) throw fail(404, 'Photo not found');
  await tx((c) => audit(c, actor(req), 'id_photo_viewed', { userId: d.user_id, documentId: d.id }));
  res.set({ 'Content-Type': d.mime, 'Cache-Control': 'private, no-store' });
  res.sendFile(filePath(d.filename));
}));

r.post('/customers/:id/decline', wrap(async (req, res) => {
  const id = Number(req.params.id);
  await tx(async (c) => {
    const { rowCount } = await c.query(`UPDATE users SET status='closed' WHERE id=$1 AND status='pending'`, [id]);
    if (!rowCount) throw fail(400, 'Only pending applications can be declined');
    await audit(c, actor(req), 'customer_declined', { userId: id });
  });
  res.json({ ok: true });
}));

// Change limit and/or freeze/unfreeze the account.
r.patch('/customers/:id', wrap(async (req, res) => {
  const id = Number(req.params.id);
  await tx(async (c) => {
    const { rows: [u] } = await c.query('SELECT * FROM users WHERE id=$1 FOR UPDATE', [id]);
    if (!u) throw fail(404, 'Customer not found');
    if (req.body.limit !== undefined) {
      const limit = toCents(req.body.limit);
      await c.query('UPDATE users SET credit_limit_cents=$2 WHERE id=$1', [id, limit]);
      await audit(c, actor(req), 'limit_changed', { userId: id, from: u.credit_limit_cents, to: limit });
    }
    if (req.body.status !== undefined) {
      if (!['approved', 'frozen'].includes(req.body.status)) throw fail(400, 'Status must be approved or frozen');
      if (u.status === 'blocked') throw fail(400, 'Unblock the account first');
      if (u.status === 'pending' || u.status === 'closed') throw fail(400, 'Approve the customer first');
      await c.query('UPDATE users SET status=$2 WHERE id=$1', [id, req.body.status]);
      await audit(c, actor(req), req.body.status === 'frozen' ? 'account_frozen' : 'account_unfrozen', { userId: id });
    }
  });
  res.json({ ok: true });
}));

// ---- Business settings: interest on/off, interest rate, store fee ----
// Changes apply to new plans and purchases only. Signed plans keep the terms in their agreement.
r.get('/settings', wrap(async (_req, res) => {
  const settings = await getSettings();
  const { rows: [earned] } = await q(
    `SELECT COALESCE(SUM(credit_cents - debit_cents) FILTER (WHERE account='revenue:merchant_fees'), 0)::int AS merchant_fees,
            COALESCE(SUM(credit_cents - debit_cents) FILTER (WHERE account='revenue:interest'), 0)::int AS interest
       FROM ledger_entries WHERE account LIKE 'revenue:%'`
  );
  const { rows: [plans] } = await q(
    `SELECT COUNT(*) FILTER (WHERE term_months IS NOT NULL)::int AS monthly,
            COUNT(*) FILTER (WHERE term_months IS NOT NULL AND interest_cents > 0)::int AS with_interest
       FROM plans`
  );
  res.json({ settings, limits: LIMITS, earned, plans });
}));

r.put('/settings', ownerOnly, wrap(async (req, res) => {
  const b = req.body || {};
  const next = {};
  for (const key of ['monthlyPlansEnabled', 'interestEnabled', 'phoneCodes']) {
    if (key in b) {
      if (typeof b[key] !== 'boolean') throw fail(400, 'Invalid setting');
      next[key] = b[key];
    }
  }
  for (const [key, label] of [['monthlyRatePct', 'Interest rate'], ['merchantFeePct', 'Store fee']]) {
    if (key in b) {
      const v = Math.round(Number(b[key]) * 100) / 100;
      const [min, max] = LIMITS[key];
      if (!Number.isFinite(v) || v < min || v > max) throw fail(400, `${label} must be between ${min}% and ${max}%`);
      next[key] = v;
    }
  }
  for (const key of ['payBank', 'payInPerson', 'supportContact']) {
    if (key in b) next[key] = String(b[key] ?? '').trim().slice(0, 400);
  }
  if (!Object.keys(next).length) throw fail(400, 'Nothing to save');
  await tx(async (c) => {
    const before = await getSettings(c);
    const changes = {};
    for (const [key, value] of Object.entries(next)) {
      if (before[key] === value) continue;
      await c.query(
        `INSERT INTO settings (key, value, updated_at, updated_by) VALUES ($1, $2, now(), $3)
         ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value, updated_at=now(), updated_by=EXCLUDED.updated_by`,
        [key, JSON.stringify(value), actor(req)]
      );
      changes[key] = { from: before[key], to: value };
    }
    if (Object.keys(changes).length) await audit(c, actor(req), 'settings_changed', { changes });
  });
  res.json({ ok: true, settings: await getSettings() });
}));

// ---- Signed agreements: view and download. Every view is logged. ----
async function loadAgreement(req) {
  const { rows: [a] } = await q('SELECT * FROM agreements WHERE id=$1', [Number(req.params.id)]);
  if (!a) throw fail(404, 'Agreement not found');
  const { rows: [user] } = await q('SELECT id, full_name, phone FROM users WHERE id=$1', [a.user_id]);
  return { a, user };
}

r.get('/agreements/:id', wrap(async (req, res) => {
  const { a, user } = await loadAgreement(req);
  const { doc, verified } = signedText(a);
  res.json({
    id: a.id, kind: a.kind, version: a.version, signature: a.signature, accepted_at: a.accepted_at, ip: a.ip,
    user_agent: a.user_agent, sha256: a.text_sha256, doc, verified, customer: { name: user.full_name, phone: user.phone },
  });
}));

r.get('/agreements/:id/pdf', wrap(async (req, res) => {
  const { a, user } = await loadAgreement(req);
  await tx((c) => audit(c, actor(req), 'agreement_viewed', { userId: user.id, agreementId: a.id }));
  sendAgreementPdf(res, { row: a, ...signedText(a), user });
}));

// ---- Revoke access ----
// Block: the customer can't log in or use their card. Everything they owe and every record
// (ID photos, agreement, payments) is kept, so you can still collect and take legal action.
r.post('/customers/:id/block', wrap(async (req, res) => {
  const id = Number(req.params.id);
  const reason = String(req.body.reason || '').trim().slice(0, 300);
  if (!reason) throw fail(400, 'Write why the account is being blocked');
  await tx(async (c) => {
    const { rows: [u] } = await c.query('SELECT status FROM users WHERE id=$1 FOR UPDATE', [id]);
    if (!u) throw fail(404, 'Customer not found');
    if (u.status === 'blocked') throw fail(400, 'This account is already blocked');
    await c.query(
      `UPDATE users SET status='blocked', status_before_block=$2, blocked_reason=$3, blocked_at=now() WHERE id=$1`,
      [id, u.status, reason]
    );
    await c.query(`UPDATE cards SET status='frozen', frozen_reason='blocked' WHERE user_id=$1`, [id]);
    await audit(c, actor(req), 'account_blocked', { userId: id, reason });
  });
  res.json({ ok: true });
}));

r.post('/customers/:id/unblock', wrap(async (req, res) => {
  const id = Number(req.params.id);
  await tx(async (c) => {
    const { rows: [u] } = await c.query('SELECT status, status_before_block FROM users WHERE id=$1 FOR UPDATE', [id]);
    if (!u) throw fail(404, 'Customer not found');
    if (u.status !== 'blocked') throw fail(400, 'This account is not blocked');
    await c.query(
      `UPDATE users SET status=$2, status_before_block=NULL, blocked_reason=NULL, blocked_at=NULL WHERE id=$1`,
      [id, u.status_before_block || 'pending']
    );
    // The card comes back, unless a payment is still overdue.
    const { rows: [late] } = await c.query(
      `SELECT 1 FROM installments i JOIN plans p ON p.id=i.plan_id WHERE p.user_id=$1 AND i.status='late' LIMIT 1`, [id]
    );
    await c.query(
      `UPDATE cards SET status=$2, frozen_reason=$3 WHERE user_id=$1 AND frozen_reason='blocked'`,
      [id, late ? 'frozen' : 'active', late ? 'late_payment' : null]
    );
    await audit(c, actor(req), 'account_unblocked', { userId: id });
  });
  res.json({ ok: true });
}));

// Delete: removes the customer and their ID photos for good. Only allowed if they never
// borrowed and never signed the agreement. Anyone with history must be blocked instead,
// because those records are your evidence and the ledger can never be changed.
r.delete('/customers/:id', ownerOnly, wrap(async (req, res) => {
  const id = Number(req.params.id);
  const files = [];
  await tx(async (c) => {
    const { rows: [u] } = await c.query('SELECT id, full_name, phone FROM users WHERE id=$1 FOR UPDATE', [id]);
    if (!u) throw fail(404, 'Customer not found');
    if (String(req.body?.confirm || '').trim().toLowerCase() !== u.full_name.toLowerCase()) {
      throw fail(400, `Type the customer's full name to confirm`);
    }
    const { rows: [h] } = await c.query(
      `SELECT (SELECT COUNT(*) FROM plans WHERE user_id=$1)::int AS plans,
              (SELECT COUNT(*) FROM agreements WHERE user_id=$1 AND kind='card')::int AS agreements`, [id]
    );
    if (h.plans || h.agreements) {
      throw fail(400, 'This customer has purchases or a signed cardholder agreement on file. Block the account instead.');
    }
    const { rows: docs } = await c.query('SELECT filename FROM id_documents WHERE user_id=$1', [id]);
    files.push(...docs.map((d) => d.filename));
    await c.query('DELETE FROM id_documents WHERE user_id=$1', [id]);
    await c.query('DELETE FROM customer_notes WHERE user_id=$1', [id]);
    await c.query(`SELECT set_config('tamarind.deleting_customer', 'on', true)`); // this transaction only
    await c.query(`DELETE FROM agreements WHERE user_id=$1 AND kind='account'`, [id]);
    await c.query('DELETE FROM authorizations WHERE user_id=$1', [id]); // only declined swipes can exist here
    await c.query('DELETE FROM cards WHERE user_id=$1', [id]);
    await c.query('DELETE FROM users WHERE id=$1', [id]);
    await audit(c, actor(req), 'customer_deleted', { userId: id, name: u.full_name, phone: u.phone, photos: files.length });
  });
  files.forEach(removeFile); // photo files go only after the database change is saved
  res.json({ ok: true });
}));

r.post('/customers/:id/notes', wrap(async (req, res) => {
  const id = Number(req.params.id);
  const body = String(req.body.body || '').trim().slice(0, 2000);
  if (!body) throw fail(400, 'Write a note first');
  await tx(async (c) => {
    const { rows: [u] } = await c.query('SELECT id FROM users WHERE id=$1', [id]);
    if (!u) throw fail(404, 'Customer not found');
    await c.query('INSERT INTO customer_notes (user_id, admin_id, body) VALUES ($1,$2,$3)', [id, req.adminId, body]);
    await audit(c, actor(req), 'note_added', { userId: id });
  });
  res.json({ ok: true });
}));

// ---- Collections: everything overdue, oldest first ----
r.get('/collections', wrap(async (_req, res) => {
  const { rows } = await q(
    `SELECT i.id, i.amount_cents, i.due_date, (CURRENT_DATE - i.due_date) AS days_late, i.seq,
            u.id AS user_id, u.full_name, u.phone, u.salary_deduction, e.name AS employer, m.name AS merchant,
            (SELECT body FROM customer_notes n WHERE n.user_id=u.id ORDER BY n.id DESC LIMIT 1) AS last_note
       FROM installments i
       JOIN plans p ON p.id=i.plan_id
       JOIN users u ON u.id=p.user_id
       JOIN merchants m ON m.id=p.merchant_id
       LEFT JOIN employers e ON e.id=u.employer_id
      WHERE i.status='late'
      ORDER BY i.due_date, i.id`
  );
  res.json(rows);
}));

// ---- Returns: refund part or all of a purchase, and pay back money owed to a customer ----
r.post('/plans/:id/refund', wrap(async (req, res) => {
  const amountCents = Math.round(Number(req.body.amount) * 100);
  const reason = String(req.body.reason || '').trim().slice(0, 120) || null;
  res.json(await tx((c) => refundPlan(c, { planId: Number(req.params.id), amountCents, reason, actor: actor(req) })));
}));

r.post('/customers/:id/pay-back', wrap(async (req, res) => {
  const id = Number(req.params.id);
  const method = ['bank_transfer', 'cash', 'cheque'].includes(req.body.method) ? req.body.method : null;
  if (!method) throw fail(400, 'Choose how you paid the customer back');
  const reference = String(req.body.reference || '').trim().slice(0, 80) || null;
  await tx(async (c) => {
    await c.query('SELECT 1 FROM users WHERE id=$1 FOR UPDATE', [id]);
    const { rows: [b] } = await c.query(
      `SELECT COALESCE(SUM(credit_cents) - SUM(debit_cents), 0)::int AS owed FROM ledger_entries WHERE account=$1`, [`payable:user:${id}`]
    );
    if (b.owed <= 0) throw fail(400, 'You do not owe this customer anything');
    await post(c, [
      { account: `payable:user:${id}`, debit: b.owed },
      { account: 'cash', credit: b.owed },
    ], { refType: 'user', refId: id, memo: `Refund paid back to customer (${method}${reference ? ` ${reference}` : ''})` });
    await audit(c, actor(req), 'customer_paid_back', { userId: id, amountCents: b.owed, method });
  });
  res.json({ ok: true });
}));

// ---- Forgotten passcode: set a temporary one (valid 24 hours) to read to the customer ----
r.post('/customers/:id/reset-passcode', wrap(async (req, res) => {
  const id = Number(req.params.id);
  let temp;
  do { temp = String(randomInt(0, 10000)).padStart(4, '0'); } while (weakPasscode(temp));
  const hash = await bcrypt.hash(temp, 10);
  await tx(async (c) => {
    const { rows: [u] } = await c.query('SELECT status FROM users WHERE id=$1 FOR UPDATE', [id]);
    if (!u) throw fail(404, 'Customer not found');
    await c.query(
      `UPDATE users SET passcode_hash=$2, passcode_must_change=true, passcode_reset_expires=now() + interval '24 hours' WHERE id=$1`, [id, hash]
    );
    await audit(c, actor(req), 'passcode_reset', { userId: id });
  });
  res.json({ passcode: temp });
}));

// ---- "I've paid" reports from customers: check the money arrived, then confirm or reject ----
r.get('/payment-reports', wrap(async (_req, res) => {
  const { rows } = await q(
    `SELECT r.id, r.user_id, r.installment_id, r.amount_cents, r.method, r.reference, r.status, r.note, r.created_at, r.reviewed_at,
            u.full_name, u.phone, m.name AS merchant, i.due_date, i.status AS installment_status, a.name AS reviewer
       FROM payment_reports r
       JOIN users u ON u.id=r.user_id
       JOIN installments i ON i.id=r.installment_id
       JOIN plans p ON p.id=i.plan_id
       JOIN merchants m ON m.id=p.merchant_id
       LEFT JOIN admins a ON a.id=r.reviewed_by
      WHERE r.status='pending' OR r.reviewed_at > now() - interval '14 days'
      ORDER BY (r.status='pending') DESC, r.created_at DESC LIMIT 100`
  );
  res.json(rows.map((r) => ({ ...r, pay_reference: `TAM-${String(r.user_id).padStart(4, '0')}` })));
}));

r.post('/payment-reports/:id/confirm', wrap(async (req, res) => {
  await tx(async (c) => {
    const { rows: [rep] } = await c.query('SELECT * FROM payment_reports WHERE id=$1 FOR UPDATE', [Number(req.params.id)]);
    if (!rep) throw fail(404, 'Not found');
    if (rep.status !== 'pending') throw fail(400, 'This was already dealt with');
    const { rows: [i] } = await c.query('SELECT status FROM installments WHERE id=$1', [rep.installment_id]);
    if (i.status !== 'paid') {
      await payInstallment(c, { installmentId: rep.installment_id, source: `${actor(req)}:${rep.method}` });
    }
    await c.query(`UPDATE payment_reports SET status='confirmed', reviewed_by=$2, reviewed_at=now() WHERE id=$1`, [rep.id, req.adminId]);
    await audit(c, actor(req), 'payment_confirmed', { userId: rep.user_id, installmentId: rep.installment_id, amountCents: rep.amount_cents });
  });
  res.json({ ok: true });
}));

r.post('/payment-reports/:id/reject', wrap(async (req, res) => {
  const note = String(req.body.note || '').trim().slice(0, 200);
  if (note.length < 3) throw fail(400, 'Tell the customer why, e.g. "No transfer with this reference has arrived"');
  await tx(async (c) => {
    const { rows: [rep] } = await c.query('SELECT * FROM payment_reports WHERE id=$1 FOR UPDATE', [Number(req.params.id)]);
    if (!rep) throw fail(404, 'Not found');
    if (rep.status !== 'pending') throw fail(400, 'This was already dealt with');
    await c.query(`UPDATE payment_reports SET status='rejected', note=$2, reviewed_by=$3, reviewed_at=now() WHERE id=$1`, [rep.id, note, req.adminId]);
    await audit(c, actor(req), 'payment_rejected', { userId: rep.user_id, installmentId: rep.installment_id, note });
  });
  res.json({ ok: true });
}));

// Record a payment taken outside the app (cash at the office, salary deduction, bank transfer).
r.post('/installments/:id/record-payment', wrap(async (req, res) => {
  const method = ['cash', 'salary_deduction', 'bank_transfer'].includes(req.body.method) ? req.body.method : null;
  if (!method) throw fail(400, 'Choose how it was paid');
  const result = await tx((c) => payInstallment(c, { installmentId: Number(req.params.id), source: `${actor(req)}:${method}` }));
  res.json(result);
}));


// Receipt for one payment, as a PDF.
r.get('/installments/:id/receipt.pdf', wrap(async (req, res) => {
  sendReceiptPdf(res, await loadReceipt(Number(req.params.id)));
}));

// Turn off salary deduction, for example when the customer has left that job. Only the customer
// can turn it on (in the app), because it needs their signature. The reason is kept as a note.
r.post('/customers/:id/salary-deduction/off', wrap(async (req, res) => {
  const id = Number(req.params.id);
  const reason = String(req.body.reason || '').trim().slice(0, 200);
  if (reason.length < 3) throw fail(400, 'Say why, for example "Left this job"');
  await tx(async (c) => {
    const { rows: [u] } = await c.query('SELECT salary_deduction FROM users WHERE id=$1 FOR UPDATE', [id]);
    if (!u) throw fail(404, 'Customer not found');
    if (!u.salary_deduction) throw fail(400, 'Salary deduction is already off');
    await c.query('UPDATE users SET salary_deduction=false WHERE id=$1', [id]);
    await c.query('INSERT INTO customer_notes (user_id, admin_id, body) VALUES ($1,$2,$3)', [id, req.adminId, `Salary deduction turned off: ${reason}`]);
    await audit(c, actor(req), 'salary_deduction_off', { userId: id, reason });
  });
  res.json({ ok: true });
}));

export default r;
