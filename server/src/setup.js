// Creates the tables and loads demo data.
//   npm run db:setup            -> create tables, seed if empty
//   npm run db:setup -- --reset -> wipe everything and start fresh
import fs from 'node:fs';
import bcrypt from 'bcryptjs';
import { pool, tx } from './db.js';
import { authorize, payInstallment } from './lib/loans.js';
import { newCardNumber } from './lib/cards.js';

const reset = process.argv.includes('--reset');

if (reset) {
  await pool.query(`DROP TABLE IF EXISTS authorizations, installments, plans, cards, users,
    merchants, employers, ledger_entries, audit_log CASCADE`);
  console.log('Dropped all tables');
}
await pool.query(fs.readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));
console.log('Schema ready');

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

  const hash = await bcrypt.hash('1234', 10);
  const { rows: [user] } = await c.query(
    `INSERT INTO users (full_name, phone, email, passcode_hash, status, credit_limit_cents, employer_id, salary_deduction)
     VALUES ('Demo Customer','4730000000','demo@example.com',$1,'approved',150000,$2,true) RETURNING id`,
    [hash, emp.id]
  );
  const card = newCardNumber();
  await c.query('INSERT INTO cards (user_id, number, expiry, cvv) VALUES ($1,$2,$3,$4)',
    [user.id, card.number, card.expiry, card.cvv]);

  // A bit of history so the app isn't empty.
  const a = await authorize(c, { cardNumber: card.number, merchantId: 1, amountCents: 60000 });
  await authorize(c, { cardNumber: card.number, merchantId: 2, amountCents: 18000 });
  await authorize(c, { cardNumber: card.number, merchantId: 6, amountCents: 200000 }); // declined: over limit
  const { rows: [first] } = await c.query(
    'SELECT id FROM installments WHERE plan_id=$1 AND seq=1', [a.planId]);
  await payInstallment(c, { installmentId: first.id, userId: user.id, source: 'salary_deduction' });
});

console.log('Seeded demo data. Log in with phone 4730000000 and passcode 1234');
await pool.end();
