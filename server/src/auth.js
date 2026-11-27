import jwt from 'jsonwebtoken';
import { q } from './db.js';

const secret = () => {
  if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET is not set in .env');
  return process.env.JWT_SECRET;
};

export const sign = (userId) => jwt.sign({ sub: userId }, secret(), { expiresIn: '12h' });
export const signAdmin = (adminId) => jwt.sign({ sub: adminId, role: 'admin' }, secret(), { expiresIn: '8h' });
export const signStore = (loginId) => jwt.sign({ sub: loginId, role: 'store' }, secret(), { expiresIn: '12h' });

const readToken = (req) => jwt.verify((req.headers.authorization || '').replace(/^Bearer /, ''), secret());

export const BLOCKED_MESSAGE = 'This account has been blocked. Contact Tamarind if you think this is a mistake.';

// Customer routes. Admin and store tokens are refused here so they can never be mixed up.
// The account is checked on every request, so blocking or deleting it takes effect at once.
export async function requireUser(req, res, next) {
  let t;
  try {
    t = readToken(req);
    if (t.role) throw new Error('staff token');
  } catch {
    return res.status(401).json({ error: 'Please log in again' });
  }
  try {
    const { rows: [u] } = await q('SELECT status FROM users WHERE id=$1', [t.sub]);
    if (!u) return res.status(401).json({ error: 'Please log in again' });
    if (u.status === 'blocked') return res.status(403).json({ error: BLOCKED_MESSAGE, blocked: true });
    req.userId = t.sub;
    next();
  } catch (e) {
    next(e);
  }
}

// Admin routes: only tokens issued by the admin login.
export function requireAdmin(req, res, next) {
  try {
    const t = readToken(req);
    if (t.role !== 'admin') throw new Error('not admin');
    req.adminId = t.sub;
    next();
  } catch {
    res.status(401).json({ error: 'Please log in again' });
  }
}

// Store portal routes: only tokens from the store login, and only while that login and its store are active.
export async function requireStore(req, res, next) {
  let t;
  try {
    t = readToken(req);
    if (t.role !== 'store') throw new Error('not store');
  } catch {
    return res.status(401).json({ error: 'Please log in again' });
  }
  try {
    const { rows: [l] } = await q(
      `SELECT l.id, l.name, l.merchant_id, m.name AS store, m.color
         FROM store_logins l JOIN merchants m ON m.id=l.merchant_id
        WHERE l.id=$1 AND l.active AND m.active`, [t.sub]
    );
    if (!l) return res.status(401).json({ error: 'This store login is turned off. Contact Tamarind.' });
    req.store = l;
    next();
  } catch (e) {
    next(e);
  }
}
