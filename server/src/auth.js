import jwt from 'jsonwebtoken';

const secret = () => {
  if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET is not set in .env');
  return process.env.JWT_SECRET;
};

export const sign = (userId) => jwt.sign({ sub: userId }, secret(), { expiresIn: '12h' });
export const signAdmin = (adminId) => jwt.sign({ sub: adminId, role: 'admin' }, secret(), { expiresIn: '8h' });

const readToken = (req) => jwt.verify((req.headers.authorization || '').replace(/^Bearer /, ''), secret());

// Customer routes. An admin token is refused here so the two can never be mixed up.
export function requireUser(req, res, next) {
  try {
    const t = readToken(req);
    if (t.role === 'admin') throw new Error('admin token');
    req.userId = t.sub;
    next();
  } catch {
    res.status(401).json({ error: 'Please log in again' });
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
