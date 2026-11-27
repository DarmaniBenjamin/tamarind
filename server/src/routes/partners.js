// Admin portal: partner stores (with their logins and payouts), partner employers and their
// payroll deduction lists, and the text/email settings check. Mounted inside routes/admin.js,
// after the admin login check.
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import PDFDocument from 'pdfkit';
import { q, tx } from '../db.js';
import { payInstallment } from '../lib/loans.js';
import { audit, post } from '../lib/ledger.js';
import { emailReady, sendEmail, sendSms, smsProvider } from '../lib/notify.js';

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

// Today in Grenada as YYYY-MM-DD.
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Grenada' });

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
r.delete('/stores/:id', wrap(async (req, res) => {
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

// ---- Store logins ----
r.post('/stores/:id/logins', wrap(async (req, res) => {
  const merchantId = Number(req.params.id);
  const name = text(req.body.name, 80);
  const email = text(req.body.email, 120).toLowerCase();
  const password = String(req.body.password || '');
  if (name.length < 2) throw fail(400, "Enter the person's name");
  if (!validEmail(email)) throw fail(400, 'Enter a valid email address');
  if (password.length < 8) throw fail(400, 'The password must be at least 8 characters');
  const hash = await bcrypt.hash(password, 10);
  await tx(async (c) => {
    const { rows: [m] } = await c.query('SELECT 1 FROM merchants WHERE id=$1', [merchantId]);
    if (!m) throw fail(404, 'Store not found');
    const { rows: [taken] } = await c.query('SELECT 1 FROM store_logins WHERE email=$1', [email]);
    if (taken) throw fail(400, 'That email already has a store login');
    const { rows: [l] } = await c.query(
      'INSERT INTO store_logins (merchant_id, name, email, password_hash) VALUES ($1,$2,$3,$4) RETURNING id',
      [merchantId, name, email, hash]
    );
    await audit(c, actor(req), 'store_login_added', { merchantId, loginId: l.id, email });
  });
  res.json({ ok: true });
}));

// Turn a login on/off or set a new password.
r.put('/stores/:id/logins/:loginId', wrap(async (req, res) => {
  const merchantId = Number(req.params.id);
  const loginId = Number(req.params.loginId);
  await tx(async (c) => {
    const { rows: [l] } = await c.query('SELECT * FROM store_logins WHERE id=$1 AND merchant_id=$2 FOR UPDATE', [loginId, merchantId]);
    if (!l) throw fail(404, 'Login not found');
    if (req.body.password !== undefined) {
      const password = String(req.body.password);
      if (password.length < 8) throw fail(400, 'The password must be at least 8 characters');
      await c.query('UPDATE store_logins SET password_hash=$2 WHERE id=$1', [loginId, await bcrypt.hash(password, 10)]);
      await audit(c, actor(req), 'store_login_password_set', { merchantId, loginId });
    }
    if (typeof req.body.active === 'boolean' && req.body.active !== l.active) {
      await c.query('UPDATE store_logins SET active=$2 WHERE id=$1', [loginId, req.body.active]);
      await audit(c, actor(req), req.body.active ? 'store_login_turned_on' : 'store_login_turned_off', { merchantId, loginId });
    }
  });
  res.json({ ok: true });
}));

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
                       WHERE du.employer_id=e.id AND du.salary_deduction AND i.status<>'paid' AND i.due_date <= $1::date), 0)::int AS due_cents
       FROM employers e LEFT JOIN users u ON u.employer_id=e.id`;

r.get('/employers', wrap(async (_req, res) => {
  const { rows } = await q(`${EMPLOYER_STATS} GROUP BY e.id ORDER BY e.active DESC, e.name`, [today()]);
  res.json(rows);
}));

r.get('/employers/:id', wrap(async (req, res) => {
  const { rows: [e] } = await q(`${EMPLOYER_STATS} WHERE e.id=$2 GROUP BY e.id`, [today(), Number(req.params.id)]);
  if (!e) throw fail(404, 'Employer not found');
  res.json({ ...e, deletable: e.customers === 0 });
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

r.delete('/employers/:id', wrap(async (req, res) => {
  const id = Number(req.params.id);
  await tx(async (c) => {
    const { rows: [e] } = await c.query('SELECT name FROM employers WHERE id=$1 FOR UPDATE', [id]);
    if (!e) throw fail(404, 'Employer not found');
    const { rows: [used] } = await c.query('SELECT 1 FROM users WHERE employer_id=$1 LIMIT 1', [id]);
    if (used) throw fail(400, 'Customers work here, so this employer can only be turned off');
    await c.query('DELETE FROM employers WHERE id=$1', [id]);
    await audit(c, actor(req), 'employer_deleted', { employerId: id, name: e.name });
  });
  res.json({ ok: true });
}));

// DATE columns come back as JS Dates at local midnight; format them without a timezone shift.
const isoDay = (d) => (d instanceof Date
  ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  : String(d).slice(0, 10));

// Everything the employer should take from pay on (or before) the pay date: every unpaid payment
// of customers who signed up for salary deduction, due on or before that date (overdue ones too).
async function payrollList(employerId, through) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(through) || Number.isNaN(Date.parse(through))) throw fail(400, 'Choose a pay date');
  const { rows: [employer] } = await q('SELECT id, name, pay_cycle, contact_name, phone, email FROM employers WHERE id=$1', [employerId]);
  if (!employer) throw fail(404, 'Employer not found');
  const { rows } = await q(
    `SELECT i.id, i.amount_cents, i.due_date, i.status, i.seq, p.id AS plan_id,
            m.name AS store,
            u.id AS user_id, u.full_name, u.phone,
            CASE WHEN u.id_number IS NULL THEN NULL ELSE RIGHT(u.id_number, 4) END AS id_last4
       FROM installments i
       JOIN plans p ON p.id=i.plan_id
       JOIN users u ON u.id=p.user_id
       JOIN merchants m ON m.id=p.merchant_id
      WHERE u.employer_id=$1 AND u.salary_deduction AND i.status<>'paid' AND i.due_date <= $2::date
      ORDER BY u.full_name, i.due_date, i.id`, [employerId, through]
  );
  const people = [];
  for (const row of rows) {
    let p = people.find((x) => x.user_id === row.user_id);
    if (!p) people.push(p = { user_id: row.user_id, full_name: row.full_name, phone: row.phone, id_last4: row.id_last4, total_cents: 0, items: [] });
    p.total_cents += row.amount_cents;
    p.items.push({ id: row.id, amount_cents: row.amount_cents, due_date: isoDay(row.due_date), status: row.status, store: row.store });
  }
  const total = people.reduce((s, p) => s + p.total_cents, 0);
  return { employer, through, people, total_cents: total, count: rows.length };
}

const ec = (c) => `EC$${(c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const dashed = (p) => String(p).replace(/^(\d{3})(\d{3})(\d{4})$/, '$1-$2-$3');
const fileSafe = (s) => s.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '');

r.get('/employers/:id/payroll', wrap(async (req, res) => {
  res.json(await payrollList(Number(req.params.id), String(req.query.through || today())));
}));

// Spreadsheet for the employer's payroll person (opens in Excel / Google Sheets).
r.get('/employers/:id/payroll.csv', wrap(async (req, res) => {
  const list = await payrollList(Number(req.params.id), String(req.query.through || today()));
  const cell = (v) => {
    const s = String(v ?? '');
    const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; // stop spreadsheet formulas
    return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const lines = [['Employee', 'Phone', 'ID ending', 'Amount to deduct (EC$)', 'Payments included'].map(cell).join(',')];
  for (const p of list.people) {
    lines.push([p.full_name, dashed(p.phone), p.id_last4 || '', (p.total_cents / 100).toFixed(2),
      p.items.map((i) => `${i.store} due ${isoDay(i.due_date)}${i.status === 'late' ? ' (overdue)' : ''}`).join('; ')].map(cell).join(','));
  }
  lines.push(['Total', '', '', (list.total_cents / 100).toFixed(2), ''].map(cell).join(','));
  await tx((c) => audit(c, actor(req), 'payroll_list_downloaded', { employerId: list.employer.id, through: list.through, format: 'csv' }));
  res.set({
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="Tamarind-Deductions-${fileSafe(list.employer.name)}-${list.through}.csv"`,
    'Cache-Control': 'private, no-store',
  });
  res.send('\uFEFF' + lines.join('\r\n') + '\r\n');
}));

// Printable deduction list to send to the employer.
r.get('/employers/:id/payroll.pdf', wrap(async (req, res) => {
  const list = await payrollList(Number(req.params.id), String(req.query.through || today()));
  await tx((c) => audit(c, actor(req), 'payroll_list_downloaded', { employerId: list.employer.id, through: list.through, format: 'pdf' }));
  const pdf = new PDFDocument({ size: 'LETTER', margins: { top: 56, bottom: 56, left: 56, right: 56 },
    info: { Title: `Salary deductions - ${list.employer.name}`, Author: 'Tamarind' } });
  res.set({
    'Content-Type': 'application/pdf',
    'Content-Disposition': `attachment; filename="Tamarind-Deductions-${fileSafe(list.employer.name)}-${list.through}.pdf"`,
    'Cache-Control': 'private, no-store',
  });
  pdf.pipe(res);
  const INK = '#14132a';
  const MUTED = '#6b6990';
  const left = 56;
  const width = pdf.page.width - 112;
  const payDate = new Date(list.through + 'T12:00:00').toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });

  pdf.font('Helvetica-Bold').fontSize(20).fillColor(INK).text('tamarind', { continued: true }).fillColor('#5a44f0').text('.');
  pdf.moveDown(0.6);
  pdf.font('Helvetica-Bold').fontSize(16).fillColor(INK).text('Salary deductions');
  pdf.font('Helvetica').fontSize(10.5).fillColor(MUTED)
    .text(`${list.employer.name}  |  Pay date ${payDate}  |  Prepared ${new Date().toLocaleDateString('en-US', { timeZone: 'America/Grenada', year: 'numeric', month: 'long', day: 'numeric' })}`);
  pdf.moveDown(0.6);
  pdf.font('Helvetica').fontSize(10).fillColor(INK).text(
    'Please deduct the amounts below from these employees\' pay, as they agreed in writing when they signed up with Tamarind, '
    + 'and send the total to Tamarind. Contact us if an employee has left or the amount cannot be deducted.', { width, lineGap: 2 });
  pdf.moveDown(1);

  const cols = [
    { label: 'Employee', w: 0.34 }, { label: 'Phone', w: 0.18 }, { label: 'ID ending', w: 0.12 },
    { label: 'Payments', w: 0.14, right: true }, { label: 'Deduct', w: 0.22, right: true },
  ];
  const row = (cells, { bold = false, color = INK, line = true } = {}) => {
    if (pdf.y > pdf.page.height - 90) pdf.addPage();
    const y = pdf.y;
    let x = left;
    pdf.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(10).fillColor(color);
    cells.forEach((c, i) => {
      const w = cols[i].w * width;
      pdf.text(c, x + 4, y, { width: w - 8, align: cols[i].right ? 'right' : 'left', lineBreak: false, ellipsis: true });
      x += w;
    });
    pdf.y = y + 20;
    if (line) pdf.moveTo(left, pdf.y - 5).lineTo(left + width, pdf.y - 5).lineWidth(0.5).strokeColor('#dcdaf0').stroke();
  };
  row(cols.map((c) => c.label), { bold: true, color: MUTED });
  if (!list.people.length) {
    pdf.font('Helvetica').fontSize(10.5).fillColor(MUTED).text('Nothing to deduct for this pay date.', left + 4, pdf.y + 4);
    pdf.moveDown(1);
  }
  for (const p of list.people) {
    row([p.full_name, dashed(p.phone), p.id_last4 ? `...${p.id_last4}` : '-', String(p.items.length), ec(p.total_cents)]);
  }
  pdf.moveDown(0.2);
  row(['Total', '', '', String(list.count), ec(list.total_cents)], { bold: true, line: false });
  pdf.moveDown(2);
  pdf.font('Helvetica').fontSize(9).fillColor(MUTED).text(
    'This list is confidential. It contains personal information shared under the customers\' signed salary deduction consent.',
    left, pdf.y, { width });
  pdf.end();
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
