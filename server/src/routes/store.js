// Store portal (/store): store staff log in, charge a customer's Tamarind card and see their sales
// and what Tamarind owes the store. Logins are created by Tamarind staff in the admin portal.
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { q, tx } from '../db.js';
import { requireStore, signStore } from '../auth.js';
import { authorize, refundPlan } from '../lib/loans.js';
import { audit } from '../lib/ledger.js';

const r = Router();
const wrap = (fn) => (req, res, next) => fn(req, res).catch(next);
const fail = (status, message) => Object.assign(new Error(message), { status });

// ---- Login: email + password, 5 wrong tries locks it for 15 minutes ----
const attempts = new Map();

r.post('/login', wrap(async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  const a = attempts.get(email);
  if (a?.until > Date.now()) return res.status(429).json({ error: 'Too many tries. Wait 15 minutes.' });
  const { rows: [l] } = await q(
    `SELECT l.*, m.name AS store, m.active AS store_active FROM store_logins l JOIN merchants m ON m.id=l.merchant_id WHERE l.email=$1`, [email]
  );
  const ok = l && (await bcrypt.compare(password, l.password_hash));
  if (!ok) {
    const count = (a?.count || 0) + 1;
    attempts.set(email, { count, until: count >= 5 ? Date.now() + 15 * 60e3 : 0 });
    return res.status(401).json({ error: 'Wrong email or password' });
  }
  attempts.delete(email);
  if (!l.active || !l.store_active) return res.status(403).json({ error: 'This store login is turned off. Contact Tamarind.' });
  await tx(async (c) => {
    await c.query('UPDATE store_logins SET last_login_at=now() WHERE id=$1', [l.id]);
    await audit(c, `store:${l.id}`, 'store_login', { merchantId: l.merchant_id, ip: req.ip });
  });
  res.json({ token: signStore(l.id), name: l.name, store: l.store });
}));

r.use(requireStore);

r.get('/me', (req, res) => res.json(req.store));

// ---- Charge a card ----
// Wrong card details are limited per login, so the expiry/CVV can't be guessed.
const mismatches = new Map(); // loginId -> { count, since }

r.post('/charge', wrap(async (req, res) => {
  const login = req.store;
  const m = mismatches.get(login.id);
  if (m && Date.now() - m.since < 15 * 60e3 && m.count >= 8) {
    throw fail(429, 'Too many wrong card details. Wait 15 minutes and try again.');
  }
  const cardNumber = String(req.body.cardNumber || '').replace(/\D/g, '');
  if (cardNumber.length !== 16) throw fail(400, 'Enter the 16-digit card number');
  const expiry = String(req.body.expiry || '').replace(/\s/g, '');
  if (!/^\d{2}\/\d{2}$/.test(expiry)) throw fail(400, 'Enter the expiry as MM/YY');
  const cvv = String(req.body.cvv || '').trim();
  if (!/^\d{3}$/.test(cvv)) throw fail(400, 'Enter the 3-digit security code');
  const amountCents = Math.round(Number(req.body.amount) * 100);
  if (!Number.isFinite(amountCents) || amountCents <= 0) throw fail(400, 'Enter the purchase amount');

  const result = await tx((c) => authorize(c, {
    cardNumber, expiry, cvv, amountCents, merchantId: login.merchant_id, storeLoginId: login.id,
  }));
  if (!result.approved && /match|not found/.test(result.reason)) {
    const cur = m && Date.now() - m.since < 15 * 60e3 ? m : { count: 0, since: Date.now() };
    mismatches.set(login.id, { ...cur, count: cur.count + 1 });
  }
  // The store never learns why a customer was declined beyond a short, polite reason.
  const reason = {
    'Over purchasing power': 'Not enough purchasing power for this amount',
    'Payment overdue': 'The customer has a payment overdue',
    'Card is frozen': 'The card is frozen. The customer can unfreeze it in the app.',
    'Card not found': "Card details don't match",
  }[result.reason] || result.reason;
  res.json(result.approved
    ? { approved: true, amountCents, downCents: result.downCents, customer: result.customer, planId: result.planId }
    : { approved: false, reason });
}));

// ---- Returns: refund part or all of one of this store's sales ----
r.post('/sales/:id/refund', wrap(async (req, res) => {
  const amountCents = Math.round(Number(req.body.amount) * 100);
  const reason = String(req.body.reason || '').trim().slice(0, 120) || null;
  const result = await tx(async (c) => {
    const { rows: [p] } = await c.query('SELECT merchant_id FROM plans WHERE id=$1', [Number(req.params.id)]);
    if (!p || p.merchant_id !== req.store.merchant_id) throw fail(404, 'Sale not found');
    return refundPlan(c, { planId: Number(req.params.id), amountCents, reason, actor: `store:${req.store.id}` });
  });
  res.json(result);
}));

// ---- Sales, money owed by Tamarind, payouts ----
r.get('/summary', wrap(async (req, res) => {
  const id = req.store.merchant_id;
  const { rows: sales } = await q(
    `SELECT p.id, p.amount_cents, p.down_payment_cents, p.merchant_fee_cents, p.refunded_cents, p.created_at,
            split_part(u.full_name, ' ', 1) || ' ' || left(split_part(u.full_name, ' ', 2), 1) || '.' AS customer,
            sl.name AS cashier
       FROM plans p JOIN users u ON u.id=p.user_id
       LEFT JOIN authorizations au ON au.plan_id=p.id
       LEFT JOIN store_logins sl ON sl.id=au.store_login_id
      WHERE p.merchant_id=$1 ORDER BY p.id DESC LIMIT 30`, [id]
  );
  const { rows: [t] } = await q(
    `SELECT COUNT(*) FILTER (WHERE (created_at AT TIME ZONE 'America/Grenada')::date = (now() AT TIME ZONE 'America/Grenada')::date)::int AS today_count,
            COALESCE(SUM(amount_cents) FILTER (WHERE (created_at AT TIME ZONE 'America/Grenada')::date = (now() AT TIME ZONE 'America/Grenada')::date), 0)::int AS today_cents,
            COALESCE(SUM(amount_cents) FILTER (WHERE created_at >= date_trunc('month', now() AT TIME ZONE 'America/Grenada') AT TIME ZONE 'America/Grenada'), 0)::int AS month_cents
       FROM plans WHERE merchant_id=$1`, [id]
  );
  const { rows: [o] } = await q(
    `SELECT COALESCE(SUM(credit_cents) - SUM(debit_cents), 0)::int AS owed FROM ledger_entries WHERE account=$1`, [`payable:merchant:${id}`]
  );
  const { rows: payouts } = await q(
    'SELECT id, amount_cents, method, reference, created_at FROM store_payouts WHERE merchant_id=$1 ORDER BY id DESC LIMIT 10', [id]
  );
  res.json({ ...t, owed_cents: o.owed, sales, payouts });
}));

export default r;
