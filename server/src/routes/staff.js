// Admin portal: staff logins (owners add and manage them) and changing your own password.
// Mounted inside routes/admin.js, after the admin login check.
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { q, tx } from '../db.js';
import { ownerOnly } from '../auth.js';
import { audit } from '../lib/ledger.js';

const r = Router();
const wrap = (fn) => (req, res, next) => fn(req, res).catch(next);
const fail = (status, message) => Object.assign(new Error(message), { status });
const actor = (req) => `admin:${req.adminId}`;

export const ROLES = ['owner', 'staff', 'viewer'];
const validEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
const MIN = 10; // same as the server command (admin-user.js)

// Your own password, whatever your role.
r.put('/me/password', wrap(async (req, res) => {
  const current = String(req.body.current || '');
  const password = String(req.body.password || '');
  if (password.length < MIN) throw fail(400, `The new password must be at least ${MIN} characters`);
  await tx(async (c) => {
    const { rows: [a] } = await c.query('SELECT password_hash FROM admins WHERE id=$1 FOR UPDATE', [req.adminId]);
    if (!a || !(await bcrypt.compare(current, a.password_hash))) throw fail(400, 'Your current password is wrong');
    await c.query('UPDATE admins SET password_hash=$2 WHERE id=$1', [req.adminId, await bcrypt.hash(password, 12)]);
    await audit(c, actor(req), 'admin_password_changed', { adminId: req.adminId });
  });
  res.json({ ok: true });
}));

r.get('/staff', ownerOnly, wrap(async (_req, res) => {
  const { rows } = await q(
    'SELECT id, name, email, role, active, last_login_at, created_at FROM admins ORDER BY active DESC, role, name'
  );
  res.json(rows);
}));

r.post('/staff', ownerOnly, wrap(async (req, res) => {
  const name = String(req.body.name || '').trim().slice(0, 80);
  const email = String(req.body.email || '').trim().toLowerCase().slice(0, 120);
  const password = String(req.body.password || '');
  const role = ROLES.includes(req.body.role) ? req.body.role : null;
  if (name.length < 2) throw fail(400, "Enter the person's name");
  if (!validEmail(email)) throw fail(400, 'Enter a valid email address');
  if (!role) throw fail(400, 'Choose what they can do');
  if (password.length < MIN) throw fail(400, `The password must be at least ${MIN} characters`);
  const hash = await bcrypt.hash(password, 12);
  await tx(async (c) => {
    const { rows: [taken] } = await c.query('SELECT 1 FROM admins WHERE email=$1', [email]);
    if (taken) throw fail(400, 'That email already has an admin login');
    const { rows: [a] } = await c.query(
      'INSERT INTO admins (name, email, password_hash, role) VALUES ($1,$2,$3,$4) RETURNING id', [name, email, hash, role]
    );
    await audit(c, actor(req), 'admin_created', { adminId: a.id, email, role });
  });
  res.json({ ok: true });
}));

// Change someone's role, turn their login off or on, or set a new password.
// You can't change your own role or turn yourself off, and there must always be an owner who can log in.
r.put('/staff/:id', ownerOnly, wrap(async (req, res) => {
  const id = Number(req.params.id);
  const b = req.body || {};
  await tx(async (c) => {
    const { rows: [a] } = await c.query('SELECT * FROM admins WHERE id=$1 FOR UPDATE', [id]);
    if (!a) throw fail(404, 'Login not found');
    const role = b.role === undefined ? a.role : b.role;
    const active = typeof b.active === 'boolean' ? b.active : a.active;
    if (!ROLES.includes(role)) throw fail(400, 'Choose what they can do');
    if (id === req.adminId && (role !== a.role || active !== a.active)) {
      throw fail(400, "You can't change your own access. Ask another owner.");
    }
    if (a.role === 'owner' && a.active && (role !== 'owner' || !active)) {
      const { rows: [{ n }] } = await c.query(`SELECT COUNT(*)::int AS n FROM admins WHERE role='owner' AND active AND id<>$1`, [id]);
      if (!n) throw fail(400, 'There must always be at least one owner');
    }
    if (role !== a.role) {
      await c.query('UPDATE admins SET role=$2 WHERE id=$1', [id, role]);
      await audit(c, actor(req), 'admin_role_changed', { adminId: id, from: a.role, to: role });
    }
    if (active !== a.active) {
      await c.query('UPDATE admins SET active=$2 WHERE id=$1', [id, active]);
      await audit(c, actor(req), active ? 'admin_turned_on' : 'admin_turned_off', { adminId: id });
    }
    if (b.password !== undefined) {
      const password = String(b.password);
      if (password.length < MIN) throw fail(400, `The password must be at least ${MIN} characters`);
      await c.query('UPDATE admins SET password_hash=$2 WHERE id=$1', [id, await bcrypt.hash(password, 12)]);
      await audit(c, actor(req), 'admin_password_set', { adminId: id });
    }
  });
  res.json({ ok: true });
}));

export default r;
