// Creates the tables and loads demo data.
//   npm run db:setup            -> create tables, seed if empty
//   npm run db:setup -- --reset -> wipe everything and start fresh
//   add --empty (or set DEMO_MODE=false in .env) for a clean live install:
//   no demo customers, stores, employers or demo admin. Then run: node src/admin-user.js
import fs from 'node:fs';
import bcrypt from 'bcryptjs';
import { pool, tx } from './db.js';
import { authorize, payInstallment, markLate } from './lib/loans.js';
import { newCardNumber } from './lib/cards.js';
import { recordSignature } from './lib/agreement.js';

// Seeded signatures are marked so they're never mistaken for real ones.
const SEED = { ip: 'seed', headers: { 'user-agent': 'Demo data (setup.js)' } };

const reset = process.argv.includes('--reset');
// Live server: never load demo data or the admin@tamarind.test login.
const empty = process.argv.includes('--empty') || process.env.DEMO_MODE === 'false';

if (reset) {
  await pool.query(`DROP TABLE IF EXISTS employer_remittances, employer_logins, refunds, payment_reports, store_payouts, authorizations, store_logins, installments, plans, cards, customer_notes, id_documents, agreements, users,
    merchants, employers, ledger_entries, audit_log, admins, settings CASCADE`);
  console.log('Dropped all tables');
}
await pool.query(fs.readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));
console.log('Schema ready');

// First admin account. Set ADMIN_EMAIL and ADMIN_PASSWORD in .env to choose your own.
const { rows: [{ admins }] } = await pool.query('SELECT COUNT(*)::int AS admins FROM admins');
if (admins === 0 && empty) {
  console.log('No admin login yet. Create yours with: node src/admin-user.js');
} else if (admins === 0) {
  const email = (process.env.ADMIN_EMAIL || 'admin@tamarind.test').toLowerCase();
  const password = process.env.ADMIN_PASSWORD || 'admin1234';
  await pool.query('INSERT INTO admins (email, name, password_hash) VALUES ($1,$2,$3)',
    [email, 'Admin', await bcrypt.hash(password, 10)]);
  console.log(`Created admin login: ${email} / ${process.env.ADMIN_PASSWORD ? '(your ADMIN_PASSWORD)' : password}`);
}

if (empty) {
  console.log('Clean install: no demo data loaded');
  await pool.end();
  process.exit(0);
}

const { rows: [{ n }] } = await pool.query('SELECT COUNT(*)::int AS n FROM users');
if (n > 0) {
  console.log('Data already present, skipping seed');
  process.exit(0);
}

await tx(async (c) => {
  const { rows: [emp] } = await c.query(
    `INSERT INTO employers (name) VALUES ('Demo Employer Ltd') RETURNING id`
  );

  const merchants = [
    ['Island Electronics', 'Electronics', 'Pay in 4, interest-free', '#2F6BFF'],
    ['Spice Basket Market', 'Groceries', 'Split any shop over EC$50', '#E3A008'],
    ['Carenage Threads', 'Apparel', 'Pay in 4, interest-free', '#D9467A'],
    ['Grand Anse Hardware', 'Home', 'Up to EC$1,500 plans', '#E8590C'],
    ['Bay Pharmacy', 'Health', 'Pay in 4, interest-free', '#12B886'],
    ['Phone Hub GND', 'Phones', 'New phones in 4 payments', '#7048E8'],
    ['Levera Sports', 'Fitness', 'Pay in 4, interest-free', '#0CA678'],
    ['Belmont Furniture', 'Home', 'Up to EC$1,500 plans', '#A6774A'],
  ];
  for (const [name, category, offer, color] of merchants) {
    await c.query('INSERT INTO merchants (name, category, offer, color) VALUES ($1,$2,$3,$4)',
      [name, category, offer, color]);
  }

  // A store login for the store portal (/store).
  await c.query(`INSERT INTO store_logins (merchant_id, name, email, password_hash) VALUES (1, 'Demo Cashier', 'store@tamarind.test', $1)`,
    [await bcrypt.hash('store1234', 10)]);
  // An employer login for the employer portal (/employer).
  await c.query(`INSERT INTO employer_logins (employer_id, name, email, password_hash) VALUES ($1, 'Demo Payroll', 'employer@tamarind.test', $2)`,
    [emp.id, await bcrypt.hash('employer1234', 10)]);

  const hash = await bcrypt.hash('1234', 10);
  const { rows: [user] } = await c.query(
    `INSERT INTO users (full_name, phone, email, passcode_hash, status, credit_limit_cents, employer_id, salary_deduction, id_verified_at)
     VALUES ('Demo Customer','4730000000','demo@example.com',$1,'approved',150000,$2,true,now()) RETURNING id`,
    [hash, emp.id]
  );
  const card = newCardNumber();
  await c.query('INSERT INTO cards (user_id, number, expiry, cvv) VALUES ($1,$2,$3,$4)',
    [user.id, card.number, card.expiry, card.cvv]);
  await recordSignature(c, { userId: user.id, kind: 'account', signature: 'Demo Customer', req: SEED });
  await recordSignature(c, { userId: user.id, kind: 'card', signature: 'Demo Customer', req: SEED });

  // A bit of history so the app isn't empty.
  const a = await authorize(c, { cardNumber: card.number, merchantId: 1, amountCents: 60000 });
  await authorize(c, { cardNumber: card.number, merchantId: 2, amountCents: 18000 });
  await authorize(c, { cardNumber: card.number, merchantId: 6, amountCents: 200000 }); // declined: over limit
  const { rows: [first] } = await c.query(
    'SELECT id FROM installments WHERE plan_id=$1 AND seq=1', [a.planId]);
  await payInstallment(c, { installmentId: first.id, userId: user.id, source: 'salary_deduction' });

  // Two applications waiting for approval.
  const applicants = [
    ['Kezia Charles', '4734445555', '1996-04-12', 'St. George', 'national_id', 'GD1996041201', 380000, emp.id, null, true],
    ['Marlon Joseph', '4736667777', '2001-09-30', 'St. Andrew', 'drivers_licence', 'DL55821', 240000, null, 'Grand Anse Car Rentals', false],
  ];
  for (const [name, phone, dob, parish, idType, idNo, income, empId, empOther, sd] of applicants) {
    const { rows: [app] } = await c.query(
      `INSERT INTO users (full_name, phone, passcode_hash, status, employer_id, employer_other, salary_deduction,
                          date_of_birth, parish, id_type, id_number, monthly_income_cents, agreed_terms_at)
       VALUES ($1,$2,$3,'pending',$4,$5,$6,$7,$8,$9,$10,$11,now()) RETURNING id`,
      [name, phone, hash, empId, empOther, sd, dob, parish, idType, idNo, income]
    );
    await recordSignature(c, { userId: app.id, kind: 'account', signature: name, req: SEED });
  }

  // A customer who missed a payment, so Collections has something in it.
  const { rows: [late] } = await c.query(
    `INSERT INTO users (full_name, phone, passcode_hash, status, credit_limit_cents, employer_id, salary_deduction, id_verified_at)
     VALUES ('Shania Mitchell','4738889999',$1,'approved',100000,$2,true,now()) RETURNING id`, [hash, emp.id]
  );
  await recordSignature(c, { userId: late.id, kind: 'account', signature: 'Shania Mitchell', req: SEED });
  await recordSignature(c, { userId: late.id, kind: 'card', signature: 'Shania Mitchell', req: SEED });
  const lateCard = newCardNumber();
  await c.query('INSERT INTO cards (user_id, number, expiry, cvv) VALUES ($1,$2,$3,$4)',
    [late.id, lateCard.number, lateCard.expiry, lateCard.cvv]);
  const b = await authorize(c, { cardNumber: lateCard.number, merchantId: 4, amountCents: 40000 });
  await c.query(`UPDATE installments SET due_date = CURRENT_DATE - 6 WHERE plan_id=$1 AND seq=1`, [b.planId]);
  await markLate(c);

  // The seeded customers were "approved before ID checks" and have no ID photos on file,
  // so, like real accounts in that position, they must upload their ID before using the card.
  await c.query('UPDATE users SET id_verified_at=NULL WHERE id = ANY($1)', [[user.id, late.id]]);
  // Salary deduction was agreed in the (seeded) account terms.
  await c.query(`UPDATE users SET salary_deduction_since=now(), salary_deduction_signature=full_name, salary_deduction_ip='seed'
                  WHERE salary_deduction AND salary_deduction_since IS NULL`);
});

console.log('Seeded demo data. Log in with phone 4730000000 and passcode 1234');
console.log('Store portal (/store): store@tamarind.test / store1234');
console.log('Employer portal (/employer): employer@tamarind.test / employer1234');
await pool.end();
