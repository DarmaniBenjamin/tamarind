# Tamarind

Buy now, pay later for Grenada. **Demo mode:** no real money moves and card numbers start with 9999.

- `server/` is Express and PostgreSQL. It holds the loan engine, the ledger and the API.
- `client/` is the React app built with Vite. It has a phone-style dark design.

## Run it locally

```bash
# 1. Database
createdb tamarind

# 2. API
cd server
cp .env.example .env      # then edit DATABASE_URL and JWT_SECRET
npm install
npm run db:setup          # creates tables and demo data
npm run dev               # http://localhost:4000

# 3. App (second terminal)
cd client
npm install
npm run dev               # http://localhost:5173
```

Demo login: **473 000 0000**, passcode **1234**.
Store terminal (fake card machine): http://localhost:5173/terminal

## How a purchase works

1. Store staff charge the card in the store portal (`/store`). `authorize()` checks the card details, the account status, any overdue payments and the purchasing power.
2. If it's approved, a plan is created: 25% down (paid to the store at the till), then 3 payments every 14 days.
3. The ledger records the customer debt and what Tamarind owes the store (the sale minus the fee minus the down payment). Admins record payouts to stores in **Stores**.
4. Every hour, `markLate()` flags missed payments and freezes those cards, and payment reminders go out by text (9am-6pm). Paying unfreezes them.
5. Customers on salary deduction: **Employers > employer** gives a deduction list (PDF or spreadsheet) for a pay date. When the employer pays, mark it received.
   Employers with a login use the employer portal (`/employer`): they download the list, see each employee's signed consent and press **We've sent the money**. Staff confirm it under **Employers**.
6. Every paid payment has a PDF receipt (customer app: Manage > plan, admin: customer page).

## Logins

- Admin (`/admin`): owners add staff in **Settings > Staff logins**, as Owner, Staff (no Settings or staff logins) or View only. `node src/admin-user.js` on the server always creates or rescues an owner login.
- Store portal (`/store`) and employer portal (`/employer`): made in the admin portal on the store's or employer's page.
- Demo logins: admin@tamarind.test / admin1234, store@tamarind.test / store1234, employer@tamarind.test / employer1234.

The ledger and audit log can't be edited or deleted.

## Production (single server)

Run `cd client && npm run build`, then `cd server && npm start`. The API serves the built app.
Set `DEMO_MODE=false` for a live server: no demo data, no on-screen sign-up codes, no demo store terminal.
Texts, email and backups are set in `server/.env` (see `.env.example`). Back up nightly with `server/scripts/backup.sh`.
