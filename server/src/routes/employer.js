// Employer portal (/employer): an employer's payroll staff see which employees pay Tamarind from
// their salary, download the deduction list for each pay date, tell Tamarind when they've sent the
// money, and see which payments Tamarind has received. Logins are made by Tamarind staff
// (admin portal: Employers > employer > Add login).
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { q, tx } from '../db.js';
import { requireEmployer, signEmployer } from '../auth.js';
import { audit } from '../lib/ledger.js';
import { getSettings } from '../lib/settings.js';
import {
  deductionAuthority, isoDay, payrollList, sendDeductionAuthorityPdf, sendPayrollCsv, sendPayrollPdf, today,
} from '../lib/payroll.js';

const r = Router();
const wrap = (fn) => (req, res, next) => fn(req, res).catch(next);
const fail = (status, message) => Object.assign(new Error(message), { status });
const actor = (req) => `employer:${req.employer.id}`;
const text = (v, max = 120) => String(v ?? '').trim().slice(0, max);

// ---- Login: email + password, 5 wrong tries locks it for 15 minutes ----
const attempts = new Map();

r.post('/login', wrap(async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  const a = attempts.get(email);
  if (a?.until > Date.now()) return res.status(429).json({ error: 'Too many tries. Wait 15 minutes.' });
  const { rows: [l] } = await q(
    `SELECT l.*, e.name AS employer, e.active AS employer_active FROM employer_logins l JOIN employers e ON e.id=l.employer_id WHERE l.email=$1`, [email]
  );
  const ok = l && (await bcrypt.compare(password, l.password_hash));
  if (!ok) {
    const count = (a?.count || 0) + 1;
    attempts.set(email, { count, until: count >= 5 ? Date.now() + 15 * 60e3 : 0 });
    return res.status(401).json({ error: 'Wrong email or password' });
  }
  attempts.delete(email);
  if (!l.active || !l.employer_active) return res.status(403).json({ error: 'This employer login is turned off. Contact Tamarind.' });
  await tx(async (c) => {
    await c.query('UPDATE employer_logins SET last_login_at=now() WHERE id=$1', [l.id]);
    await audit(c, `employer:${l.id}`, 'employer_login', { employerId: l.employer_id, ip: req.ip });
  });
  res.json({ token: signEmployer(l.id), name: l.name, employer: l.employer });
}));

r.use(requireEmployer);

r.get('/me', (req, res) => res.json(req.employer));

const through = (req) => String(req.query.through || today());

// Everything on one page: this pay date's list, employees on salary deduction, and payments sent.
r.get('/summary', wrap(async (req, res) => {
  const id = req.employer.employer_id;
  const list = await payrollList(id, through(req));
  const { rows: employees } = await q(
    `SELECT u.id, u.full_name, u.phone, u.salary_deduction_since,
            CASE WHEN u.id_number IS NULL THEN NULL ELSE RIGHT(u.id_number, 4) END AS id_last4,
            COALESCE(SUM(i.amount_cents) FILTER (WHERE i.status<>'paid'), 0)::int AS left_cents,
            MIN(i.due_date) FILTER (WHERE i.status<>'paid' AND i.amount_cents > 0) AS next_due,
            COUNT(*) FILTER (WHERE i.status='late')::int AS overdue
       FROM users u
       LEFT JOIN plans p ON p.user_id=u.id
       LEFT JOIN installments i ON i.plan_id=p.id
      WHERE u.employer_id=$1 AND u.salary_deduction AND u.status NOT IN ('pending','closed') -- not applications
      GROUP BY u.id ORDER BY u.full_name`, [id]
  );
  const { rows: remittances } = await q(
    `SELECT er.id, er.pay_date, er.amount_cents, cardinality(er.installment_ids)::int AS count, er.reference, er.status,
            er.received_cents, er.review_note, er.reviewed_at, er.created_at, el.name AS sent_by
       FROM employer_remittances er LEFT JOIN employer_logins el ON el.id=er.login_id
      WHERE er.employer_id=$1 ORDER BY er.id DESC LIMIT 20`, [id]
  );
  // Payments Tamarind has received by salary deduction from this employer's staff.
  const { rows: received } = await q(
    `SELECT i.id, i.amount_cents, i.paid_at, u.full_name
       FROM installments i JOIN plans p ON p.id=i.plan_id JOIN users u ON u.id=p.user_id
      WHERE u.employer_id=$1 AND i.status='paid' AND i.paid_via='salary_deduction' AND i.amount_cents > 0
      ORDER BY i.paid_at DESC, i.id DESC LIMIT 30`, [id]
  );
  const { rows: [m] } = await q(
    `SELECT COALESCE(SUM(i.amount_cents), 0)::int AS cents
       FROM installments i JOIN plans p ON p.id=i.plan_id JOIN users u ON u.id=p.user_id
      WHERE u.employer_id=$1 AND i.status='paid' AND i.paid_via='salary_deduction'
        AND i.paid_at >= date_trunc('month', now() AT TIME ZONE 'America/Grenada') AT TIME ZONE 'America/Grenada'`, [id]
  );
  const s = await getSettings();
  res.json({
    list,
    employees: employees.map((e) => ({ ...e, next_due: e.next_due ? isoDay(e.next_due) : null })),
    remittances: remittances.map((x) => ({ ...x, pay_date: isoDay(x.pay_date) })),
    received,
    received_month_cents: m.cents,
    pay_to: s.payBank || '',
    support: s.supportContact || '',
  });
}));

r.get('/payroll.csv', wrap(async (req, res) => {
  const list = await payrollList(req.employer.employer_id, through(req));
  await tx((c) => audit(c, actor(req), 'payroll_list_downloaded', { employerId: list.employer.id, through: list.through, format: 'csv' }));
  sendPayrollCsv(res, list);
}));

r.get('/payroll.pdf', wrap(async (req, res) => {
  const list = await payrollList(req.employer.employer_id, through(req));
  await tx((c) => audit(c, actor(req), 'payroll_list_downloaded', { employerId: list.employer.id, through: list.through, format: 'pdf' }));
  sendPayrollPdf(res, list, { payTo: (await getSettings()).payBank });
}));

// An employee's signed salary deduction authority (proof they agreed).
r.get('/employees/:id/authority.pdf', wrap(async (req, res) => {
  const a = await deductionAuthority(Number(req.params.id));
  if (a.employer_id !== req.employer.employer_id || ['pending', 'closed'].includes(a.status)) throw fail(404, 'Employee not found');
  sendDeductionAuthorityPdf(res, a);
}));

// "We've sent the money": the payments deducted from this pay date's list. Tamarind checks it arrived.
r.post('/remittances', wrap(async (req, res) => {
  const id = req.employer.employer_id;
  const payDate = String(req.body.payDate || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(payDate) || Number.isNaN(Date.parse(payDate))) throw fail(400, 'Choose the pay date');
  const ids = Array.isArray(req.body.installmentIds) ? [...new Set(req.body.installmentIds.map(Number))].filter(Number.isInteger) : [];
  if (!ids.length) throw fail(400, 'Choose who you deducted from');
  const reference = text(req.body.reference, 80) || null;
  const note = text(req.body.note, 300) || null;
  const made = await tx(async (c) => {
    const { rows } = await c.query(
      `SELECT i.id, i.amount_cents FROM installments i JOIN plans p ON p.id=i.plan_id JOIN users u ON u.id=p.user_id
        WHERE i.id = ANY($1) AND u.employer_id=$2 AND u.salary_deduction AND i.status<>'paid' AND i.amount_cents > 0
        FOR UPDATE OF i`, [ids, id]
    );
    if (rows.length !== ids.length) throw fail(400, 'Some of those payments were already paid. Reload the page and try again.');
    const { rows: [dupe] } = await c.query(
      `SELECT 1 FROM employer_remittances WHERE employer_id=$1 AND status='pending' AND installment_ids && $2::int[] LIMIT 1`, [id, ids]
    );
    if (dupe) throw fail(400, "You've already told us about some of these. We'll confirm them soon.");
    const amount = rows.reduce((s, x) => s + x.amount_cents, 0);
    const { rows: [rm] } = await c.query(
      `INSERT INTO employer_remittances (employer_id, login_id, pay_date, installment_ids, amount_cents, reference, note)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`, [id, req.employer.id, payDate, ids, amount, reference, note]
    );
    await audit(c, actor(req), 'remittance_sent', { employerId: id, remittanceId: rm.id, count: ids.length, amountCents: amount });
    return { id: rm.id, amount_cents: amount, count: ids.length };
  });
  res.json(made);
}));

// The employee no longer works here: Tamarind is told (a note on the customer) and turns off the deduction.
r.post('/employees/:id/left', wrap(async (req, res) => {
  const userId = Number(req.params.id);
  const note = text(req.body.note, 200);
  await tx(async (c) => {
    const { rows: [u] } = await c.query(`SELECT employer_id FROM users WHERE id=$1 AND salary_deduction AND status NOT IN ('pending','closed')`, [userId]);
    if (!u || u.employer_id !== req.employer.employer_id) throw fail(404, 'Employee not found');
    await c.query('INSERT INTO customer_notes (user_id, admin_id, body) VALUES ($1, NULL, $2)', [userId,
      `${req.employer.employer} (${req.employer.name}) says this person no longer works there.${note ? ` ${note}` : ''} Turn off salary deduction and collect another way.`]);
    await audit(c, actor(req), 'employee_left_reported', { userId, employerId: req.employer.employer_id });
  });
  res.json({ ok: true });
}));

export default r;
