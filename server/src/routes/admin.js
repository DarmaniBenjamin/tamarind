// Admin portal API: staff approve customers, set limits and chase late payments.
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { q, tx } from '../db.js';
import { signAdmin, requireAdmin } from '../auth.js';
import { payInstallment } from '../lib/loans.js';
import { audit } from '../lib/ledger.js';
import { newCardNumber } from '../lib/cards.js';
import { filePath } from '../lib/documents.js';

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
  await tx((c) => audit(c, `admin:${admin.id}`, 'admin_login', { ip: req.ip }));
  res.json({ token: signAdmin(admin.id), name: admin.name });
}));

r.use(requireAdmin);
const actor = (req) => `admin:${req.adminId}`;

r.get('/me', wrap(async (req, res) => {
  const { rows: [a] } = await q('SELECT id, name, email FROM admins WHERE id=$1', [req.adminId]);
  if (!a) throw fail(401, 'Please log in again');
  res.json(a);
}));

// ---- Overview numbers ----
r.get('/overview', wrap(async (_req, res) => {
  const { rows: [c] } = await q(
    `SELECT COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE status='pending')::int AS pending,
            COUNT(*) FILTER (WHERE status='approved')::int AS approved,
            COUNT(*) FILTER (WHERE status='frozen')::int AS frozen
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
      WHERE a.action NOT IN ('login', 'admin_login', 'id_photo_viewed')
      ORDER BY a.id DESC LIMIT 12`
  );
  res.json({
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
  const status = ['pending', 'approved', 'frozen', 'closed'].includes(req.query.status) ? req.query.status : null;
  const search = String(req.query.q || '').trim();
  const { rows } = await q(
    `SELECT u.id, u.full_name, u.phone, u.email, u.status, u.credit_limit_cents, u.salary_deduction, u.created_at,
            COALESCE(e.name, u.employer_other) AS employer,
            COALESCE(SUM(i.amount_cents) FILTER (WHERE i.status<>'paid'),0)::int AS owed,
            COALESCE(SUM(i.amount_cents) FILTER (WHERE i.status='late'),0)::int AS overdue
       FROM users u
       LEFT JOIN employers e ON e.id=u.employer_id
       LEFT JOIN plans p ON p.user_id=u.id
       LEFT JOIN installments i ON i.plan_id=p.id
      WHERE ($1::text IS NULL OR u.status=$1)
        AND ($2 = '' OR u.full_name ILIKE '%' || $2 || '%' OR u.phone LIKE '%' || $2 || '%')
      GROUP BY u.id, e.name, u.employer_other
      ORDER BY (u.status='pending') DESC, u.created_at DESC`,
    [status, search]
  );
  res.json(rows);
}));

r.get('/customers/:id', wrap(async (req, res) => {
  const id = Number(req.params.id);
  const { rows: [u] } = await q(
    `SELECT u.id, u.full_name, u.phone, u.email, u.status, u.credit_limit_cents, u.salary_deduction, u.created_at,
            COALESCE(e.name, u.employer_other) AS employer, (u.employer_id IS NOT NULL) AS partner_employer,
            u.date_of_birth, date_part('year', age(u.date_of_birth))::int AS age, u.parish, u.id_type,
            CASE WHEN u.id_number IS NULL THEN NULL ELSE '•••• ' || RIGHT(u.id_number, 4) END AS id_masked,
            u.monthly_income_cents, u.agreed_terms_at, u.id_review_note
       FROM users u LEFT JOIN employers e ON e.id=u.employer_id WHERE u.id=$1`, [id]
  );
  if (!u) throw fail(404, 'Customer not found');
  const { rows: [card] } = await q(
    'SELECT id, RIGHT(number,4) AS last4, status, frozen_reason FROM cards WHERE user_id=$1 ORDER BY id DESC LIMIT 1', [id]
  );
  const { rows: plans } = await q(
    `SELECT p.id, p.amount_cents, p.down_payment_cents, p.status, p.created_at, m.name AS merchant, m.color
       FROM plans p JOIN merchants m ON m.id=p.merchant_id WHERE p.user_id=$1 ORDER BY p.id DESC`, [id]
  );
  const { rows: inst } = await q(
    `SELECT i.id, i.plan_id, i.seq, i.due_date, i.amount_cents, i.status, i.paid_at
       FROM installments i JOIN plans p ON p.id=i.plan_id WHERE p.user_id=$1 ORDER BY i.due_date, i.seq`, [id]
  );
  const { rows: documents } = await q(
    `SELECT id, kind, mime, bytes, created_at,
            ROW_NUMBER() OVER (PARTITION BY kind ORDER BY id DESC) = 1 AS latest
       FROM id_documents WHERE user_id=$1 ORDER BY kind, id DESC`, [id]
  );
  const { rows: notes } = await q(
    `SELECT n.id, n.body, n.created_at, a.name AS author
       FROM customer_notes n LEFT JOIN admins a ON a.id=n.admin_id
      WHERE n.user_id=$1 ORDER BY n.id DESC`, [id]
  );
  res.json({
    ...u,
    card: card || null,
    owed: inst.filter((i) => i.status !== 'paid').reduce((s, i) => s + i.amount_cents, 0),
    plans: plans.map((p) => ({ ...p, installments: inst.filter((i) => i.plan_id === p.id) })),
    documents,
    notes,
  });
}));

const toCents = (v) => {
  const cents = Math.round(Number(v) * 100);
  if (!Number.isFinite(cents) || cents < 0 || cents > 10_000_000) throw fail(400, 'Enter a limit between EC$0 and EC$100,000');
  return cents;
};

// Approve: set a limit and issue a card if they don't have one yet.
r.post('/customers/:id/approve', wrap(async (req, res) => {
  const id = Number(req.params.id);
  const limit = toCents(req.body.limit);
  if (limit < 1000) throw fail(400, 'Set a limit of at least EC$10');
  await tx(async (c) => {
    const { rows: [u] } = await c.query('SELECT status FROM users WHERE id=$1 FOR UPDATE', [id]);
    if (!u) throw fail(404, 'Customer not found');
    // Proof of ID is required before anyone can spend.
    const { rows: kinds } = await c.query('SELECT DISTINCT kind FROM id_documents WHERE user_id=$1', [id]);
    const have = kinds.map((k) => k.kind);
    if (!have.includes('id_front') || !have.includes('selfie')) {
      throw fail(400, 'This customer has not uploaded their ID photo and selfie yet');
    }
    await c.query(`UPDATE users SET status='approved', credit_limit_cents=$2, id_review_note=NULL WHERE id=$1`, [id, limit]);
    const { rows: [card] } = await c.query('SELECT id FROM cards WHERE user_id=$1', [id]);
    if (!card) {
      const n = newCardNumber();
      await c.query('INSERT INTO cards (user_id, number, expiry, cvv) VALUES ($1,$2,$3,$4)', [id, n.number, n.expiry, n.cvv]);
    }
    await audit(c, actor(req), 'customer_approved', { userId: id, limitCents: limit });
  });
  res.json({ ok: true });
}));

// Ask the customer to take new photos (blurry, doesn't match, expired ID...).
r.post('/customers/:id/request-photos', wrap(async (req, res) => {
  const id = Number(req.params.id);
  const reason = String(req.body.reason || '').trim().slice(0, 300);
  if (!reason) throw fail(400, 'Tell the customer what to fix');
  await tx(async (c) => {
    const { rowCount } = await c.query(`UPDATE users SET id_review_note=$2 WHERE id=$1 AND status='pending'`, [id, reason]);
    if (!rowCount) throw fail(400, 'Only pending applications can be sent back');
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
      if (u.status === 'pending' || u.status === 'closed') throw fail(400, 'Approve the customer first');
      await c.query('UPDATE users SET status=$2 WHERE id=$1', [id, req.body.status]);
      await audit(c, actor(req), req.body.status === 'frozen' ? 'account_frozen' : 'account_unfrozen', { userId: id });
    }
  });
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

// Record a payment taken outside the app (cash at the office, salary deduction, bank transfer).
r.post('/installments/:id/record-payment', wrap(async (req, res) => {
  const method = ['cash', 'salary_deduction', 'bank_transfer'].includes(req.body.method) ? req.body.method : null;
  if (!method) throw fail(400, 'Choose how it was paid');
  const result = await tx((c) => payInstallment(c, { installmentId: Number(req.params.id), source: `${actor(req)}:${method}` }));
  res.json(result);
}));

export default r;
