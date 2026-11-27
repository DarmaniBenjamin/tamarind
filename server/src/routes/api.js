import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { q, tx } from '../db.js';
import { sign, requireUser } from '../auth.js';
import { purchasingPower, payInstallment } from '../lib/loans.js';
import { audit } from '../lib/ledger.js';

const r = Router();
const wrap = (fn) => (req, res, next) => fn(req, res).catch(next);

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
  await tx((c) => audit(c, `user:${user.id}`, 'login', { ip: req.ip }));
  res.json({ token: sign(user.id), name: user.full_name.split(' ')[0] });
}));

r.use(requireUser);

// ---- Home screen summary ----
r.get('/me', wrap(async (req, res) => {
  const { rows: [u] } = await q(
    `SELECT u.*, e.name AS employer FROM users u LEFT JOIN employers e ON e.id=u.employer_id WHERE u.id=$1`,
    [req.userId]
  );
  const power = await purchasingPower({ query: q }, req.userId);
  const { rows: docs } = await q('SELECT DISTINCT kind FROM id_documents WHERE user_id=$1', [req.userId]);
  const { rows: [due] } = await q(
    `SELECT COALESCE(SUM(i.amount_cents) FILTER (WHERE i.status='late' OR date_trunc('month', i.due_date) = date_trunc('month', CURRENT_DATE)),0)::int AS this_month,
            COUNT(*) FILTER (WHERE i.status='late')::int AS late
       FROM installments i JOIN plans p ON p.id=i.plan_id
      WHERE p.user_id=$1 AND i.status<>'paid'`, [req.userId]
  );
  res.json({
    name: u.full_name,
    firstName: u.full_name.split(' ')[0],
    phone: u.phone,
    email: u.email,
    status: u.status,
    limit: u.credit_limit_cents,
    power,
    dueThisMonth: due.this_month,
    lateCount: due.late,
    employer: u.employer || u.employer_other,
    salaryDeduction: u.salary_deduction,
    appliedAt: u.created_at,
    idPhotos: docs.map((d) => d.kind),
    idReviewNote: u.id_review_note,
  });
}));

r.get('/merchants', wrap(async (_req, res) => {
  const { rows } = await q('SELECT * FROM merchants ORDER BY id');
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

r.post('/card/freeze', wrap(async (req, res) => {
  const freeze = !!req.body.frozen;
  const { rows: [c] } = await q('SELECT * FROM cards WHERE user_id=$1 ORDER BY id DESC LIMIT 1', [req.userId]);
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
  const { rows: plans } = await q(
    `SELECT p.*, m.name AS merchant, m.color FROM plans p JOIN merchants m ON m.id=p.merchant_id
      WHERE p.user_id=$1 ORDER BY p.created_at DESC, p.id DESC`, [req.userId]
  );
  const { rows: inst } = await q(
    `SELECT i.* FROM installments i JOIN plans p ON p.id=i.plan_id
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
      autopay: p.autopay,
      status: p.status,
      createdAt: p.created_at,
      totalPayments: items.length + 1,            // + the down payment
      paidPayments: paid + 1,
      remaining: items.filter((i) => i.status !== 'paid').reduce((s, i) => s + i.amount_cents, 0),
      installments: items.map((i) => ({
        id: i.id, seq: i.seq, dueDate: i.due_date, amount: i.amount_cents, status: i.status, paidAt: i.paid_at,
      })),
    };
  }));
}));

r.post('/installments/:id/pay', wrap(async (req, res) => {
  const result = await tx((c) => payInstallment(c, { installmentId: Number(req.params.id), userId: req.userId }));
  res.json(result);
}));

export default r;
