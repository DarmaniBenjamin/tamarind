// Create your own admin login, or change the password of an existing one.
// On the server:  cd /opt/tamarind/server && sudo -u tamarind node src/admin-user.js
// It asks for an email, a name and a password (typed twice, hidden), and can remove the demo login.
import 'dotenv/config';
import readline from 'node:readline';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { pool, tx } from './db.js';
import { audit } from './lib/ledger.js';

const DEMO = 'admin@tamarind.test';

// One reader for the whole session; typed lines are queued until a question takes them.
// While hiding, the question is shown but not what's typed.
const tty = !!process.stdin.isTTY;
const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: tty });
let hiding = false;
rl._writeToOutput = (s) => { if (!hiding) rl.output.write(s); };
const lines = [];
let waiting = null;
let ended = false;
rl.on('line', (l) => { if (waiting) { const w = waiting; waiting = null; w(l); } else lines.push(l); });
rl.on('close', () => { ended = true; if (waiting) waiting(null); });

function ask(question, { hidden = false } = {}) {
  rl.output.write(question);
  hiding = hidden && tty;
  return new Promise((resolve, reject) => {
    const done = (answer) => {
      if (hiding) rl.output.write('\n');
      hiding = false;
      if (answer === null) return reject(new Error('Cancelled'));
      if (!tty) rl.output.write('\n');
      resolve(answer.trim());
    };
    if (lines.length) done(lines.shift());
    else if (ended) done(null);
    else waiting = done;
  });
}

async function main() {
  console.log('\nTamarind: set up an admin login\n');

  let email = '';
  while (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    email = (await ask('Email: ')).toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) console.log('  That does not look like an email address. Try again.');
  }
  const { rows: [existing] } = await pool.query('SELECT id, name FROM admins WHERE email=$1', [email]);
  const name = (await ask(`Your name${existing ? ` [${existing.name}]` : ''}: `)) || existing?.name || 'Admin';

  let password = '';
  for (;;) {
    password = await ask('Password (at least 10 characters, hidden): ', { hidden: true });
    if (password.length < 10) { console.log('  Too short. Use at least 10 characters.'); continue; }
    const again = await ask('Type the password again: ', { hidden: true });
    if (again !== password) { console.log("  The passwords don't match. Try again."); continue; }
    break;
  }

  const hash = await bcrypt.hash(password, 12);
  await tx(async (c) => {
    if (existing) {
      // Run on the server, so it can always rescue an owner login: it's made an owner and turned on.
      await c.query(`UPDATE admins SET name=$2, password_hash=$3, role='owner', active=true WHERE id=$1`, [existing.id, name, hash]);
      await audit(c, 'server', 'admin_password_changed', { adminId: existing.id, email });
    } else {
      const { rows: [a] } = await c.query(`INSERT INTO admins (email, name, password_hash, role) VALUES ($1,$2,$3,'owner') RETURNING id`, [email, name, hash]);
      await audit(c, 'server', 'admin_created', { adminId: a.id, email });
    }
  });
  console.log(`\n${existing ? 'Updated' : 'Created'} admin login: ${email}`);

  // Offer to retire the demo login once a real one exists.
  const { rows: [demo] } = await pool.query('SELECT id FROM admins WHERE email=$1', [DEMO]);
  if (demo && email !== DEMO) {
    const yes = /^y/i.test(await ask(`\nRemove the demo login ${DEMO}? (y/N): `));
    if (yes) {
      await tx(async (c) => {
        const { rows: [{ notes }] } = await c.query('SELECT COUNT(*)::int AS notes FROM customer_notes WHERE admin_id=$1', [demo.id]);
        if (notes) {
          // It wrote customer notes, which must keep their author. Lock it instead: nobody knows this password.
          await c.query('UPDATE admins SET password_hash=$2 WHERE id=$1', [demo.id, await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 12)]);
          await audit(c, 'server', 'admin_locked', { adminId: demo.id, email: DEMO });
          console.log(`Locked ${DEMO}: it can no longer log in (kept because it wrote customer notes).`);
        } else {
          await c.query('DELETE FROM admins WHERE id=$1', [demo.id]);
          await audit(c, 'server', 'admin_removed', { adminId: demo.id, email: DEMO });
          console.log(`Removed ${DEMO}.`);
        }
      });
    }
  }

  const { rows } = await pool.query('SELECT email, name, role, active FROM admins ORDER BY id');
  console.log('\nAdmin logins now:');
  for (const r of rows) console.log(`  ${r.email}  (${r.name}, ${r.role}${r.active ? '' : ', turned off'})`);
  console.log('');
}

main().then(() => { rl.close(); return pool.end(); }).catch(async (e) => {
  const code = e.code || e.errors?.[0]?.code;
  const why = code === 'ECONNREFUSED' ? "Can't reach the database. Is PostgreSQL running? Try: sudo systemctl enable --now postgresql"
    : code === '28P01' ? 'The database password in DATABASE_URL (.env) is wrong.'
    : code === '3D000' ? 'The database named in DATABASE_URL (.env) does not exist.'
    : code === '42P01' ? 'Tables are missing. Run: npm run db:setup'
    : e.message || code || String(e);
  console.error('\nError:', why);
  rl.close();
  await pool.end();
  process.exit(1);
});
