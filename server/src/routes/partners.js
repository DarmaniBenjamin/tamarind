// Admin portal: partner stores (with their logins and payouts), partner employers and their
// payroll deduction lists, and the text/email settings check. Mounted inside routes/admin.js,
// after the admin login check.
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { q, tx } from '../db.js';
import { ownerOnly } from '../auth.js';
import { payInstallment } from '../lib/loans.js';
import { audit, post } from '../lib/ledger.js';
import { emailReady, sendEmail, sendSms, smsProvider } from '../lib/notify.js';
import { getSettings } from '../lib/settings.js';
import { deductionAuthority, payrollList, sendDeductionAuthorityPdf, sendPayrollCsv, sendPayrollPdf, today } from '../lib/payroll.js';

const r = Router();
const wrap = (fn) => (req, res, next) => fn(req, res).catch(next);
const fail = (status, message) => Object.assign(new Error(message), { status });
const actor = (req) => `admin:${req.adminId}`;

const text = (v, max = 120) => String(v ?? '').trim().slice(0, max);
const optional = (v, max = 120) => text(v, max) || null;
const validEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
const COLORS = ['#2F6BFF', '#E3A008', '#D9467A', '#E8590C', '#12B886', '#7048E8', '#0CA678', '#A6774A', '#6C5CF5'];
const PAY_CYCLES = ['weekly', 'biweekly', 'semimonthly', 'monthly'];
const PAYOUT_METHODS = ['bank_transfer', 'cheque', 'cash'];

const toCents = (v, what = 'an amount') => {
  const cents = Math.round(Number(v) * 100);
  if (!Number.isFinite(cents) || cents <= 0 || cents > 100_000_000) throw fail(400, `Enter ${what}`);
  return cents;
};

// =====================================================================
// Stores
// =====================================================================

// What we still owe each store = sales minus our fee minus down payments the store took, minus payouts.
const STORE_STATS = `
  SELECT m.id, m.name, m.category, m.offer, m.color, m.active, m.contact_name, m.phone, m.email, m.payout_details, m.created_at,
         COALESCE(s.sales, 0)::int AS sales, COALESCE(s.sales_cents, 0)::int AS sales_cents, COALESCE(s.fees_cents, 0)::int AS fees_cents,
         s.last_sale_at,
         COALESCE(l.owed_cents, 0)::int AS owed_cents,
         (SELECT COUNT(*)::int FROM store_logins sl WHERE sl.merchant_id = m.id AND sl.active) AS logins
    FROM merchants m
    LEFT JOIN (SELECT merchant_id, COUNT(*) AS sales, SUM(amount_cents) AS sales_cents, SUM(merchant_fee_cents) AS fees_cents,
                      MAX(created_at) AS last_sale_at
                 FROM plans GROUP BY merchant_id) s ON s.merchant_id = m.id
    LEFT JOIN (SELECT account, SUM(credit_cents) - SUM(debit_cents) AS owed_cents
                 FROM ledger_entries WHERE account LIKE 'payable:merchant:%' GROUP BY account) l
           ON l.account = 'payable:merchant:' || m.id`;

r.get('/stores', wrap(async (_req, res) => {
  const { rows } = await q(`${STORE_STATS} ORDER BY m.active DESC, m.name`);
  res.json(rows);
}));

function storeFields(b) {
  const name = text(b.name, 80);
  if (name.length < 2) throw fail(400, 'Enter the store name');
  const category = text(b.category, 40) || 'Store';
  const offer = text(b.offer, 80) || 'Pay in 4, interest-free';
  const color = COLORS.includes(b.color) ? b.color : COLORS[0];
  const email = optional(b.email, 120)?.toLowerCase() || null;
  if (email && !validEmail(email)) throw fail(400, "Check the store's email address");
  return { name, category, offer, color, contact_name: optional(b.contactName, 80), phone: optional(b.phone, 30), email,
    payout_details: optional(b.payoutDetails, 300) };
}

r.post('/stores', wrap(async (req, res) => {
  const f = storeFields(req.body || {});
  const store = await tx(async (c) => {
    const { rows: [m] } = await c.query(
      `INSERT INTO merchants (name, category, offer, color, contact_name, phone, email, payout_details)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id, name`,
      [f.name, f.category, f.offer, f.color, f.contact_name, f.phone, f.email, f.payout_details]
    );
    await audit(c, actor(req), 'store_added', { merchantId: m.id, name: m.name });
    return m;
  });
  res.json(store);
}));

r.put('/stores/:id', wrap(async (req, res) => {
  const id = Number(req.params.id);
  const f = storeFields(req.body || {});
  const active = req.body.active !== false;
  await tx(async (c) => {
    const { rows: [old] } = await c.query('SELECT active FROM merchants WHERE id=$1 FOR UPDATE', [id]);
    if (!old) throw fail(404, 'Store not found');
    await c.query(
      `UPDATE merchants SET name=$2, category=$3, offer=$4, color=$5, contact_name=$6, phone=$7, email=$8, payout_details=$9, active=$10
        WHERE id=$1`,
      [id, f.name, f.category, f.offer, f.color, f.contact_name, f.phone, f.email, f.payout_details, active]
    );
    const action = old.active === active ? 'store_updated' : active ? 'store_turned_on' : 'store_turned_off';
    await audit(c, actor(req), action, { merchantId: id, name: f.name });
  });
  res.json({ ok: true });
}));

// Only a store that never made a sale can be deleted. Others are turned off.
r.delete('/stores/:id', ownerOnly, wrap(async (req, res) => {
  const id = Number(req.params.id);
  await tx(async (c) => {
    const { rows: [m] } = await c.query('SELECT name FROM merchants WHERE id=$1 FOR UPDATE', [id]);
    if (!m) throw fail(404, 'Store not found');
    const { rows: [used] } = await c.query(
      `SELECT EXISTS (SELECT 1 FROM plans WHERE merchant_id=$1) OR EXISTS (SELECT 1 FROM authorizations WHERE merchant_id=$1)
           OR EXISTS (SELECT 1 FROM store_payouts WHERE merchant_id=$1) AS used`, [id]
    );
    if (used.used) throw fail(400, 'This store has sales on record, so it can only be turned off');
    await c.query('DELETE FROM store_logins WHERE merchant_id=$1', [id]);
    await c.query('DELETE FROM merchants WHERE id=$1', [id]);
    await audit(c, actor(req), 'store_deleted', { merchantId: id, name: m.name });
  });
  res.json({ ok: true });
}));

r.get('/stores/:id', wrap(async (req, res) => {
  const id = Number(req.params.id);
  const { rows: [store] } = await q(`${STORE_STATS} WHERE m.id=$1`, [id]);
  if (!store) throw fail(404, 'Store not found');
  const { rows: logins } = await q(
    'SELECT id, name, email, active, last_login_at, created_at FROM store_logins WHERE merchant_id=$1 ORDER BY active DESC, name', [id]
  );
  const { rows: payouts } = await q(
    `SELECT p.id, p.amount_cents, p.method, p.reference, p.created_at, a.name AS admin
       FROM store_payouts p LEFT JOIN admins a ON a.id=p.admin_id WHERE p.merchant_id=$1 ORDER BY p.id DESC LIMIT 50`, [id]
  );
  const { rows: recentSales } = await q(
    `SELECT p.id, p.amount_cents, p.down_payment_cents, p.merchant_fee_cents, p.refunded_cents, p.created_at, u.full_name AS customer, sl.name AS cashier
       FROM plans p JOIN users u ON u.id=p.user_id
       LEFT JOIN authorizations au ON au.plan_id=p.id
       LEFT JOIN store_logins sl ON sl.id=au.store_login_id
      WHERE p.merchant_id=$1 ORDER BY p.id DESC LIMIT 50`, [id]
  );
  const deletable = store.sales === 0 && payouts.length === 0
    && !(await q('SELECT 1 FROM authorizations WHERE merchant_id=$1 LIMIT 1', [id])).rows.length;
  res.json({ ...store, logins, payouts, recent_sales: recentSales, deletable });
}));

// ---- Portal logins: store staff (/store) and employer payroll staff (/employer) ----
// Same rules for both: a name, an email to log in with, a password of 8+ characters.
// Logins are never deleted (sales and remittances keep who made them); they are turned off instead.
function loginRoutes({ kind, path, table, parent, parentTable, missing }) {
  r.post(`/${path}/:id/logins`, wrap(async (req, res) => {
    const parentId = Number(req.params.id);
    const name = text(req.body.name, 80);
    const email = text(req.body.email, 120).toLowerCase();
    const password = String(req.body.password || '');
    if (name.length < 2) throw fail(400, "Enter the person's name");
    if (!validEmail(email)) throw fail(400, 'Enter a valid email address');
    if (password.length < 8) throw fail(400, 'The password must be at least 8 characters');
    const hash = await bcrypt.hash(password, 10);
    await tx(async (c) => {
      const { rows: [found] } = await c.query(`SELECT 1 FROM ${parentTable} WHERE id=$1`, [parentId]);
      if (!found) throw fail(404, missing);
      const { rows: [taken] } = await c.query(`SELECT 1 FROM ${table} WHERE email=$1`, [email]);
      if (taken) throw fail(400, `That email already has a ${kind} login`);
      const { rows: [l] } = await c.query(
        `INSERT INTO ${table} (${parent}, name, email, password_hash) VALUES ($1,$2,$3,$4) RETURNING id`,
        [parentId, name, email, hash]
      );
      await audit(c, actor(req), `${kind}_login_added`, { [kind === 'store' ? 'merchantId' : 'employerId']: parentId, loginId: l.id, email });
    });
    res.json({ ok: true });
  }));

  // Turn a login on/off or set a new password.
  r.put(`/${path}/:id/logins/:loginId`, wrap(async (req, res) => {
    const parentId = Number(req.params.id);
    const loginId = Number(req.params.loginId);
    const ref = { [kind === 'store' ? 'merchantId' : 'employerId']: parentId, loginId };
    await tx(async (c) => {
      const { rows: [l] } = await c.query(`SELECT * FROM ${table} WHERE id=$1 AND ${parent}=$2 FOR UPDATE`, [loginId, parentId]);
      if (!l) throw fail(404, 'Login not found');
      if (req.body.password !== undefined) {
        const password = String(req.body.password);
        if (password.length < 8) throw fail(400, 'The password must be at least 8 characters');
        await c.query(`UPDATE ${table} SET password_hash=$2 WHERE id=$1`, [loginId, await bcrypt.hash(password, 10)]);
        await audit(c, actor(req), `${kind}_login_password_set`, ref);
      }
      if (typeof req.body.active === 'boolean' && req.body.active !== l.active) {
        await c.query(`UPDATE ${table} SET active=$2 WHERE id=$1`, [loginId, req.body.active]);
        await audit(c, actor(req), req.body.active ? `${kind}_login_turned_on` : `${kind}_login_turned_off`, ref);
      }
    });
    res.json({ ok: true });
  }));
}
loginRoutes({ kind: 'store', path: 'stores', table: 'store_logins', parent: 'merchant_id', parentTable: 'merchants', missing: 'Store not found' });
loginRoutes({ kind: 'employer', path: 'employers', table: 'employer_logins', parent: 'employer_id', parentTable: 'employers', missing: 'Employer not found' });

// ---- Payouts: money sent to the store for its sales ----
r.post('/stores/:id/payouts', wrap(async (req, res) => {
  const merchantId = Number(req.params.id);
  const amount = toCents(req.body.amount, 'the amount paid');
  const method = PAYOUT_METHODS.includes(req.body.method) ? req.body.method : null;
  if (!method) throw fail(400, 'Choose how the store was paid');
  const reference = optional(req.body.reference, 80);
  await tx(async (c) => {
    const { rows: [m] } = await c.query('SELECT name FROM merchants WHERE id=$1 FOR UPDATE', [merchantId]);
    if (!m) throw fail(404, 'Store not found');
    const { rows: [b] } = await c.query(
      `SELECT COALESCE(SUM(credit_cents) - SUM(debit_cents), 0)::int AS owed FROM ledger_entries WHERE account=$1`,
      [`payable:merchant:${merchantId}`]
    );
    if (amount > b.owed) throw fail(400, `That's more than you owe this store (EC$${(b.owed / 100).toFixed(2)})`);
    const { rows: [p] } = await c.query(
      `INSERT INTO store_payouts (merchant_id, amount_cents, method, reference, admin_id) VALUES ($1,$2,$3,$4,$5) RETURNING id`,
      [merchantId, amount, method, reference, req.adminId]
    );
    await post(c, [
      { account: `payable:merchant:${merchantId}`, debit: amount },
      { account: 'cash', credit: amount },
    ], { refType: 'store_payout', refId: p.id, memo: `Payout to ${m.name} (${method}${reference ? ` ${reference}` : ''})` });
    await audit(c, actor(req), 'store_paid_out', { merchantId, payoutId: p.id, amountCents: amount, name: m.name });
  });
  res.json({ ok: true });
}));

// =====================================================================
// Employers and payroll deductions
// =====================================================================

const EMPLOYER_STATS = `
    SELECT e.id, e.name, e.pay_cycle, e.active, e.contact_name, e.phone, e.email, e.created_at,
            COUNT(u.id)::int AS customers,
            COUNT(u.id) FILTER (WHERE u.salary_deduction)::int AS deduction_customers,
            COALESCE((SELECT SUM(i.amount_cents) FROM installments i JOIN plans p ON p.id=i.plan_id JOIN users du ON du.id=p.user_id
                       WHERE du.employer_id=e.id AND du.salary_deduction AND i.status<>'paid' AND i.due_date <= $1::date), 0)::int AS due_cents,
            (SELECT COUNT(*)::int FROM employer_remittances er WHERE er.employer_id=e.id AND er.status='pending') AS to_confirm,
            (SELECT COUNT(*)::int FROM employer_logins el WHERE el.employer_id=e.id AND el.active) AS logins
       FROM employers e LEFT JOIN users u ON u.employer_id=e.id`;

r.get('/employers', wrap(async (_req, res) => {
  const { rows } = await q(`${EMPLOYER_STATS} GROUP BY e.id ORDER BY e.active DESC, e.name`, [today()]);
  res.json(rows);
}));

r.get('/employers/:id', wrap(async (req, res) => {
  const { rows: [e] } = await q(`${EMPLOYER_STATS} WHERE e.id=$2 GROUP BY e.id`, [today(), Number(req.params.id)]);
  if (!e) throw fail(404, 'Employer not found');
  const { rows: logins } = await q(
    'SELECT id, name, email, active, last_login_at, created_at FROM employer_logins WHERE employer_id=$1 ORDER BY active DESC, name', [e.id]
  );
  const { rows: remittances } = await q(
    `SELECT er.id, er.pay_date, er.amount_cents, cardinality(er.installment_ids)::int AS count, er.reference, er.note, er.status,
            er.received_cents, er.review_note, er.reviewed_at, er.created_at, el.name AS sent_by, a.name AS reviewed_by
       FROM employer_remittances er LEFT JOIN employer_logins el ON el.id=er.login_id LEFT JOIN admins a ON a.id=er.reviewed_by
      WHERE er.employer_id=$1 ORDER BY (er.status='pending') DESC, er.id DESC LIMIT 20`, [e.id]
  );
  res.json({ ...e, logins, remittances, deletable: e.customers === 0 && remittances.length === 0 });
}));

function employerFields(b) {
  const name = text(b.name, 80);
  if (name.length < 2) throw fail(400, 'Enter the employer name');
  const email = optional(b.email, 120)?.toLowerCase() || null;
  if (email && !validEmail(email)) throw fail(400, "Check the payroll contact's email address");
  const payCycle = PAY_CYCLES.includes(b.payCycle) ? b.payCycle : 'monthly';
  return { name, payCycle, contact_name: optional(b.contactName, 80), phone: optional(b.phone, 30), email };
}

r.post('/employers', wrap(async (req, res) => {
  const f = employerFields(req.body || {});
  const e = await tx(async (c) => {
    const { rows: [row] } = await c.query(
      'INSERT INTO employers (name, pay_cycle, contact_name, phone, email) VALUES ($1,$2,$3,$4,$5) RETURNING id, name',
      [f.name, f.payCycle, f.contact_name, f.phone, f.email]
    );
    await audit(c, actor(req), 'employer_added', { employerId: row.id, name: row.name });
    return row;
  });
  res.json(e);
}));

r.put('/employers/:id', wrap(async (req, res) => {
  const id = Number(req.params.id);
  const f = employerFields(req.body || {});
  const active = req.body.active !== false;
  await tx(async (c) => {
    const { rows: [old] } = await c.query('SELECT active FROM employers WHERE id=$1 FOR UPDATE', [id]);
    if (!old) throw fail(404, 'Employer not found');
    await c.query('UPDATE employers SET name=$2, pay_cycle=$3, contact_name=$4, phone=$5, email=$6, active=$7 WHERE id=$1',
      [id, f.name, f.payCycle, f.contact_name, f.phone, f.email, active]);
    const action = old.active === active ? 'employer_updated' : active ? 'employer_turned_on' : 'employer_turned_off';
    await audit(c, actor(req), action, { employerId: id, name: f.name });
  });
  res.json({ ok: true });
}));

r.delete('/employers/:id', ownerOnly, wrap(async (req, res) => {
  const id = Number(req.params.id);
  await tx(async (c) => {
    const { rows: [e] } = await c.query('SELECT name FROM employers WHERE id=$1 FOR UPDATE', [id]);
    if (!e) throw fail(404, 'Employer not found');
    const { rows: [used] } = await c.query('SELECT 1 FROM users WHERE employer_id=$1 LIMIT 1', [id]);
    if (used) throw fail(400, 'Customers work here, so this employer can only be turned off');
    const { rows: [sent] } = await c.query('SELECT 1 FROM employer_remittances WHERE employer_id=$1 LIMIT 1', [id]);
    if (sent) throw fail(400, 'This employer has sent payments, so it can only be turned off');
    await c.query('DELETE FROM employer_logins WHERE employer_id=$1', [id]);
    await c.query('DELETE FROM employers WHERE id=$1', [id]);
    await audit(c, actor(req), 'employer_deleted', { employerId: id, name: e.name });
  });
  res.json({ ok: true });
}));

r.get('/employers/:id/payroll', wrap(async (req, res) => {
  res.json(await payrollList(Number(req.params.id), String(req.query.through || today())));
}));

// Spreadsheet for the employer's payroll person (opens in Excel / Google Sheets).
r.get('/employers/:id/payroll.csv', wrap(async (req, res) => {
  const list = await payrollList(Number(req.params.id), String(req.query.through || today()));
  await tx((c) => audit(c, actor(req), 'payroll_list_downloaded', { employerId: list.employer.id, through: list.through, format: 'csv' }));
  sendPayrollCsv(res, list);
}));

// Printable deduction list to send to the employer.
r.get('/employers/:id/payroll.pdf', wrap(async (req, res) => {
  const list = await payrollList(Number(req.params.id), String(req.query.through || today()));
  await tx((c) => audit(c, actor(req), 'payroll_list_downloaded', { employerId: list.employer.id, through: list.through, format: 'pdf' }));
  sendPayrollPdf(res, list, { payTo: (await getSettings()).payBank });
}));

// The employer sent the money: mark the chosen payments paid.
r.post('/employers/:id/payroll/paid', wrap(async (req, res) => {
  const employerId = Number(req.params.id);
  const ids = Array.isArray(req.body.installmentIds) ? [...new Set(req.body.installmentIds.map(Number))].filter(Number.isInteger) : [];
  if (!ids.length) throw fail(400, 'Choose the payments the employer paid');
  const reference = optional(req.body.reference, 80);
  const done = await tx(async (c) => {
    const { rows } = await c.query(
      `SELECT i.id FROM installments i JOIN plans p ON p.id=i.plan_id JOIN users u ON u.id=p.user_id
        WHERE i.id = ANY($1) AND u.employer_id=$2 AND u.salary_deduction AND i.status<>'paid'`, [ids, employerId]
    );
    if (rows.length !== ids.length) throw fail(400, 'Some of those payments are already paid or not for this employer. Reload and try again.');
    let total = 0;
    for (const { id } of rows) {
      await payInstallment(c, { installmentId: id, source: `${actor(req)}:salary_deduction` });
      const { rows: [i] } = await c.query('SELECT amount_cents FROM installments WHERE id=$1', [id]);
      total += i.amount_cents;
    }
    await audit(c, actor(req), 'payroll_received', { employerId, count: rows.length, amountCents: total, reference });
    return { count: rows.length, total_cents: total };
  });
  res.json(done);
}));

// ---- The employer said they sent the money (employer portal): check it arrived ----
async function pendingRemittance(c, employerId, remittanceId) {
  const { rows: [rm] } = await c.query(
    'SELECT * FROM employer_remittances WHERE id=$1 AND employer_id=$2 FOR UPDATE', [remittanceId, employerId]
  );
  if (!rm) throw fail(404, 'Payment not found');
  if (rm.status !== 'pending') throw fail(400, 'This was already checked. Reload the page.');
  return rm;
}

// Money is in: mark every listed payment that's still unpaid as paid by salary deduction.
r.post('/employers/:id/remittances/:rid/confirm', wrap(async (req, res) => {
  const employerId = Number(req.params.id);
  const done = await tx(async (c) => {
    const rm = await pendingRemittance(c, employerId, Number(req.params.rid));
    const { rows } = await c.query(
      `SELECT i.id, i.amount_cents FROM installments i JOIN plans p ON p.id=i.plan_id JOIN users u ON u.id=p.user_id
        WHERE i.id = ANY($1) AND u.employer_id=$2 AND i.status<>'paid' ORDER BY i.id`, [rm.installment_ids, employerId]
    );
    let total = 0;
    for (const i of rows) {
      await payInstallment(c, { installmentId: i.id, source: `${actor(req)}:salary_deduction` });
      total += i.amount_cents;
    }
    await c.query(
      `UPDATE employer_remittances SET status='confirmed', received_cents=$2, reviewed_by=$3, reviewed_at=now() WHERE id=$1`,
      [rm.id, total, req.adminId]
    );
    await audit(c, actor(req), 'remittance_confirmed', { employerId, remittanceId: rm.id, count: rows.length, amountCents: total });
    return { count: rows.length, total_cents: total, already_paid: rm.installment_ids.length - rows.length };
  });
  res.json(done);
}));

// Not found: nothing is marked paid. The employer sees the note in their portal.
r.post('/employers/:id/remittances/:rid/reject', wrap(async (req, res) => {
  const employerId = Number(req.params.id);
  const note = text(req.body.note, 200);
  if (note.length < 3) throw fail(400, 'Say what was wrong, so the employer can fix it');
  await tx(async (c) => {
    const rm = await pendingRemittance(c, employerId, Number(req.params.rid));
    await c.query(
      `UPDATE employer_remittances SET status='rejected', review_note=$2, reviewed_by=$3, reviewed_at=now() WHERE id=$1`,
      [rm.id, note, req.adminId]
    );
    await audit(c, actor(req), 'remittance_rejected', { employerId, remittanceId: rm.id });
  });
  res.json({ ok: true });
}));

// The customer's signed salary deduction authority, to give their employer.
r.get('/customers/:id/salary-deduction.pdf', wrap(async (req, res) => {
  const a = await deductionAuthority(Number(req.params.id));
  sendDeductionAuthorityPdf(res, a);
}));

// =====================================================================
// Texts and emails: what's set up, and a test message
// =====================================================================

r.get('/notify', (_req, res) => res.json({ sms: smsProvider(), email: emailReady() }));

r.post('/notify/test', wrap(async (req, res) => {
  const msg = 'Test message from Tamarind. If you got this, texts are working.';
  try {
    if (req.body.email) {
      const email = text(req.body.email, 120);
      if (!validEmail(email)) throw fail(400, 'Enter a valid email address');
      const out = await sendEmail(email, 'Tamarind test email', msg.replace('texts', 'emails'));
      return res.json({ ok: true, ...out });
    }
    const phone = String(req.body.phone || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
    if (!/^\d{10}$/.test(phone)) throw fail(400, 'Enter a 10-digit phone number');
    res.json({ ok: true, ...(await sendSms(phone, msg)) });
  } catch (e) {
    if (e.status) throw e;
    throw fail(502, `Not sent: ${e.message}`);
  }
}));

export default r;
