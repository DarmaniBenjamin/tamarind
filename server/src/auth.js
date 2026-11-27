import jwt from 'jsonwebtoken';
import { q } from './db.js';

const secret = () => {
  if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET is not set in .env');
  return process.env.JWT_SECRET;
};

export const sign = (userId) => jwt.sign({ sub: userId }, secret(), { expiresIn: '12h' });
export const signAdmin = (adminId) => jwt.sign({ sub: adminId, role: 'admin' }, secret(), { expiresIn: '8h' });

const readToken = (req) => jwt.verify((req.headers.authorization || '').replace(/^Bearer /, ''), secret());

export const BLOCKED_MESSAGE = 'This account has been blocked. Contact Tamarind if you think this is a mistake.';

// Customer routes. An admin token is refused here so the two can never be mixed up.
// The account is checked on every request, so blocking or deleting it takes effect at once.
export async function requireUser(req, res, next) {
  let t;
  try {
    t = readToken(req);
    if (t.role === 'admin') throw new Error('admin token');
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
