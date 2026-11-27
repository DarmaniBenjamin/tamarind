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

1. A card is swiped. `authorize()` checks the card, the account status, any overdue payments and the purchasing power.
2. If it's approved, a plan is created: 25% down, then 3 payments every 14 days.
3. The ledger records the customer debt, the payment to the store (minus the merchant fee) and the down payment.
4. Every hour, `markLate()` flags missed payments and freezes those cards. Paying unfreezes them.

The ledger and audit log can't be edited or deleted.

## Production (single server)

Run `cd client && npm run build`, then `cd server && npm start`. The API serves the built app.
Set `DEMO_MODE=false` to switch off the store-terminal endpoints.
