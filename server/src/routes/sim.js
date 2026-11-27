// DEMO ONLY: a fake store terminal and a manual "run the daily job" button.
// When a real card issuer is connected, their webhook calls authorize() instead.
import { Router } from 'express';
import { q, tx } from '../db.js';
import { authorize, markLate } from '../lib/loans.js';

const r = Router();
const wrap = (fn) => (req, res, next) => fn(req, res).catch(next);

r.use((req, res, next) => {
  if (process.env.DEMO_MODE === 'false') return res.status(404).end();
  next();
});

r.get('/merchants', wrap(async (_req, res) => {
  const { rows } = await q('SELECT id, name, color FROM merchants WHERE active ORDER BY id');
  res.json(rows);
}));

r.post('/swipe', wrap(async (req, res) => {
  const cardNumber = String(req.body.cardNumber || '').replace(/\D/g, '');
  const amountCents = Math.round(Number(req.body.amount) * 100);
  const merchantId = Number(req.body.merchantId);
  const result = await tx((c) => authorize(c, { cardNumber, merchantId, amountCents }));
  res.json(result);
}));

r.post('/run-daily', wrap(async (_req, res) => {
  const plansMarkedLate = await tx((c) => markLate(c));
  res.json({ plansMarkedLate });
}));

export default r;
