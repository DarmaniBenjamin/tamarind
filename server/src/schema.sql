-- Tamarind BNPL demo schema. All money is stored in cents (EC$).

CREATE TABLE IF NOT EXISTS employers (
  id            SERIAL PRIMARY KEY,
  name          TEXT NOT NULL,
  pay_cycle     TEXT NOT NULL DEFAULT 'biweekly'
);

CREATE TABLE IF NOT EXISTS users (
  id                 SERIAL PRIMARY KEY,
  full_name          TEXT NOT NULL,
  phone              TEXT NOT NULL UNIQUE,
  email              TEXT,
  passcode_hash      TEXT NOT NULL,
  status             TEXT NOT NULL DEFAULT 'pending'
                     CHECK (status IN ('pending','approved','frozen','closed')),
  credit_limit_cents INTEGER NOT NULL DEFAULT 0,
  employer_id        INTEGER REFERENCES employers(id),
  salary_deduction   BOOLEAN NOT NULL DEFAULT false,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS merchants (
  id          SERIAL PRIMARY KEY,
  name        TEXT NOT NULL,
  category    TEXT NOT NULL,
  offer       TEXT NOT NULL,
  color       TEXT NOT NULL DEFAULT '#6C5CF5'
);

CREATE TABLE IF NOT EXISTS cards (
  id          SERIAL PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id),
  number      TEXT NOT NULL UNIQUE,      -- demo only: a real issuer holds the PAN
  expiry      TEXT NOT NULL,
  cvv         TEXT NOT NULL,             -- demo only
  status      TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','frozen')),
  frozen_reason TEXT,                    -- 'user' or 'late_payment'
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS plans (
  id                 SERIAL PRIMARY KEY,
  user_id            INTEGER NOT NULL REFERENCES users(id),
  merchant_id        INTEGER NOT NULL REFERENCES merchants(id),
  amount_cents       INTEGER NOT NULL,
  down_payment_cents INTEGER NOT NULL,
  installments       INTEGER NOT NULL,
  merchant_fee_cents INTEGER NOT NULL,
  autopay            BOOLEAN NOT NULL DEFAULT true,
  status             TEXT NOT NULL DEFAULT 'active'
                     CHECK (status IN ('active','completed','late','defaulted')),
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS installments (
  id           SERIAL PRIMARY KEY,
  plan_id      INTEGER NOT NULL REFERENCES plans(id),
  seq          INTEGER NOT NULL,
  due_date     DATE NOT NULL,
  amount_cents INTEGER NOT NULL,
  status       TEXT NOT NULL DEFAULT 'due' CHECK (status IN ('due','paid','late')),
  paid_at      TIMESTAMPTZ,
  UNIQUE (plan_id, seq)
);

CREATE TABLE IF NOT EXISTS authorizations (
  id             SERIAL PRIMARY KEY,
  card_id        INTEGER REFERENCES cards(id),
  user_id        INTEGER REFERENCES users(id),
  merchant_id    INTEGER REFERENCES merchants(id),
  amount_cents   INTEGER NOT NULL,
  approved       BOOLEAN NOT NULL,
  decline_reason TEXT,
  plan_id        INTEGER REFERENCES plans(id),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Double-entry ledger. Every movement of money is two or more rows that balance.
CREATE TABLE IF NOT EXISTS ledger_entries (
  id           BIGSERIAL PRIMARY KEY,
  txn_id       UUID NOT NULL,
  account      TEXT NOT NULL,   -- e.g. 'receivable:user:3', 'payable:merchant:2', 'cash', 'revenue:fees'
  debit_cents  INTEGER NOT NULL DEFAULT 0 CHECK (debit_cents >= 0),
  credit_cents INTEGER NOT NULL DEFAULT 0 CHECK (credit_cents >= 0),
  ref_type     TEXT,
  ref_id       INTEGER,
  memo         TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Staff who use the admin portal.
CREATE TABLE IF NOT EXISTS admins (
  id            SERIAL PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE,
  name          TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Staff notes on a customer (calls made, promises to pay, etc.).
CREATE TABLE IF NOT EXISTS customer_notes (
  id          SERIAL PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id),
  admin_id    INTEGER REFERENCES admins(id),
  body        TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS audit_log (
  id          BIGSERIAL PRIMARY KEY,
  actor       TEXT NOT NULL,
  action      TEXT NOT NULL,
  details     JSONB,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- The ledger and audit log can only be added to, never changed or deleted.
CREATE OR REPLACE FUNCTION block_changes() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS ledger_no_change ON ledger_entries;
CREATE TRIGGER ledger_no_change BEFORE UPDATE OR DELETE ON ledger_entries
  FOR EACH ROW EXECUTE FUNCTION block_changes();

DROP TRIGGER IF EXISTS audit_no_change ON audit_log;
CREATE TRIGGER audit_no_change BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION block_changes();

-- Sign-up details (added after the first version, so existing databases get them too).
ALTER TABLE users ADD COLUMN IF NOT EXISTS date_of_birth DATE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS parish TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS id_type TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS id_number TEXT;          -- encrypt this before going live
ALTER TABLE users ADD COLUMN IF NOT EXISTS monthly_income_cents INTEGER;
ALTER TABLE users ADD COLUMN IF NOT EXISTS employer_other TEXT;     -- when the employer isn't a partner
ALTER TABLE users ADD COLUMN IF NOT EXISTS agreed_terms_at TIMESTAMPTZ;

-- Proof of ID photos. Never deleted: kept as a legal record.
CREATE TABLE IF NOT EXISTS id_documents (
  id          SERIAL PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id),
  kind        TEXT NOT NULL CHECK (kind IN ('id_front','id_back','selfie')),
  filename    TEXT NOT NULL,
  mime        TEXT NOT NULL,
  bytes       INTEGER NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_docs_user ON id_documents(user_id);
ALTER TABLE users ADD COLUMN IF NOT EXISTS id_review_note TEXT;  -- set when staff ask for new photos

-- Signed cardholder agreements. Never changed or deleted: legal evidence of what was agreed.
CREATE TABLE IF NOT EXISTS agreements (
  id          SERIAL PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id),
  version     TEXT NOT NULL,
  text_sha256 TEXT NOT NULL,   -- fingerprint of the exact text the customer saw
  signature   TEXT NOT NULL,   -- the full name they typed
  ip          TEXT,
  user_agent  TEXT,
  accepted_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_agreements_user ON agreements(user_id);
DROP TRIGGER IF EXISTS agreements_no_change ON agreements;
CREATE TRIGGER agreements_no_change BEFORE UPDATE OR DELETE ON agreements
  FOR EACH ROW EXECUTE FUNCTION block_changes();

CREATE INDEX IF NOT EXISTS idx_inst_plan ON installments(plan_id);
CREATE INDEX IF NOT EXISTS idx_plans_user ON plans(user_id);
CREATE INDEX IF NOT EXISTS idx_auth_user ON authorizations(user_id);
CREATE INDEX IF NOT EXISTS idx_ledger_account ON ledger_entries(account);

-- When staff checked the customer's ID photos. Card, purchasing power and new purchases
-- stay locked until this is set, including for accounts approved before ID checks existed.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='users' AND column_name='id_verified_at') THEN
    ALTER TABLE users ADD COLUMN id_verified_at TIMESTAMPTZ;
    -- One time only: accounts already approved with an ID photo and selfie on file count as verified.
    UPDATE users u SET id_verified_at = now()
     WHERE u.status IN ('approved','frozen')
       AND EXISTS (SELECT 1 FROM id_documents d WHERE d.user_id=u.id AND d.kind='id_front')
       AND EXISTS (SELECT 1 FROM id_documents d WHERE d.user_id=u.id AND d.kind='selfie');
  END IF;
END $$;

-- Blocked accounts: staff revoked access completely (can't log in, card frozen, records kept).
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_status_check;
ALTER TABLE users ADD CONSTRAINT users_status_check
  CHECK (status IN ('pending','approved','frozen','closed','blocked'));
ALTER TABLE users ADD COLUMN IF NOT EXISTS blocked_reason TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS blocked_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS status_before_block TEXT;  -- restored on unblock

-- Agreements are now of two kinds: 'account' (signed at sign-up) and 'card' (signed to get the card).
-- content is an exact copy of the text that was signed; its SHA-256 is text_sha256.
ALTER TABLE agreements ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'card';
ALTER TABLE agreements ADD COLUMN IF NOT EXISTS content TEXT;

-- Signed agreements can never be edited. The only delete allowed is the account-terms copy of a
-- customer being deleted from the admin portal (which switches this on for that one transaction).
-- Cardholder agreements can never be deleted at all.
CREATE OR REPLACE FUNCTION agreements_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' AND OLD.kind = 'account' AND current_setting('tamarind.deleting_customer', true) = 'on' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'agreements are append-only';
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS agreements_no_change ON agreements;
CREATE TRIGGER agreements_no_change BEFORE UPDATE OR DELETE ON agreements
  FOR EACH ROW EXECUTE FUNCTION agreements_guard();

-- Monthly plans: a Pay in 4 purchase switched to 3-24 monthly payments with interest.
ALTER TABLE plans ADD COLUMN IF NOT EXISTS term_months INTEGER;            -- NULL = Pay in 4
ALTER TABLE plans ADD COLUMN IF NOT EXISTS interest_cents INTEGER NOT NULL DEFAULT 0;
ALTER TABLE plans ADD COLUMN IF NOT EXISTS monthly_rate_pct NUMERIC(5,2);
ALTER TABLE plans ADD COLUMN IF NOT EXISTS converted_at TIMESTAMPTZ;
ALTER TABLE plans ADD COLUMN IF NOT EXISTS plan_agreement_id INTEGER REFERENCES agreements(id);

-- Business settings from the admin Settings page (interest on/off, rate, store fee...).
CREATE TABLE IF NOT EXISTS settings (
  key        TEXT PRIMARY KEY,
  value      JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by TEXT
);

-- Stores and employers are managed from the admin portal. Once they have history they are
-- switched off (active=false) instead of deleted.
ALTER TABLE merchants ADD COLUMN IF NOT EXISTS active BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE merchants ADD COLUMN IF NOT EXISTS contact_name TEXT;
ALTER TABLE merchants ADD COLUMN IF NOT EXISTS phone TEXT;
ALTER TABLE merchants ADD COLUMN IF NOT EXISTS email TEXT;
ALTER TABLE merchants ADD COLUMN IF NOT EXISTS payout_details TEXT;   -- bank and account the store is paid to
ALTER TABLE merchants ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE employers ADD COLUMN IF NOT EXISTS active BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE employers ADD COLUMN IF NOT EXISTS contact_name TEXT;
ALTER TABLE employers ADD COLUMN IF NOT EXISTS phone TEXT;
ALTER TABLE employers ADD COLUMN IF NOT EXISTS email TEXT;
ALTER TABLE employers ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now();

-- Store staff logins for the store portal (/store), where they charge customers' cards.
CREATE TABLE IF NOT EXISTS store_logins (
  id             SERIAL PRIMARY KEY,
  merchant_id    INTEGER NOT NULL REFERENCES merchants(id),
  name           TEXT NOT NULL,
  email          TEXT NOT NULL UNIQUE,
  password_hash  TEXT NOT NULL,
  active         BOOLEAN NOT NULL DEFAULT true,
  last_login_at  TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE authorizations ADD COLUMN IF NOT EXISTS store_login_id INTEGER REFERENCES store_logins(id);

-- Money paid out to stores for their sales (we owe each store the purchase minus our fee).
CREATE TABLE IF NOT EXISTS store_payouts (
  id            SERIAL PRIMARY KEY,
  merchant_id   INTEGER NOT NULL REFERENCES merchants(id),
  amount_cents  INTEGER NOT NULL CHECK (amount_cents > 0),
  method        TEXT NOT NULL,
  reference     TEXT,
  admin_id      INTEGER REFERENCES admins(id),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
DROP TRIGGER IF EXISTS payouts_no_change ON store_payouts;
CREATE TRIGGER payouts_no_change BEFORE UPDATE OR DELETE ON store_payouts
  FOR EACH ROW EXECUTE FUNCTION block_changes();

-- Text reminders already sent, so nobody gets the same one twice.
ALTER TABLE installments ADD COLUMN IF NOT EXISTS reminder_sent_at TIMESTAMPTZ;
ALTER TABLE installments ADD COLUMN IF NOT EXISTS late_notice_sent_at TIMESTAMPTZ;

-- Customer says "I've paid" (bank transfer or in person). Staff check the money arrived, then
-- confirm it (the payment is marked paid) or reject it with a note the customer sees.
CREATE TABLE IF NOT EXISTS payment_reports (
  id              SERIAL PRIMARY KEY,
  user_id         INTEGER NOT NULL REFERENCES users(id),
  installment_id  INTEGER NOT NULL REFERENCES installments(id),
  amount_cents    INTEGER NOT NULL,
  method          TEXT NOT NULL CHECK (method IN ('bank_transfer','in_person','other')),
  reference       TEXT,
  status          TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','confirmed','rejected')),
  note            TEXT,
  reviewed_by     INTEGER REFERENCES admins(id),
  reviewed_at     TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_reports_status ON payment_reports(status);
CREATE UNIQUE INDEX IF NOT EXISTS one_pending_report ON payment_reports(installment_id) WHERE status = 'pending';

-- Passcode reset by staff: the customer logs in with a temporary passcode (valid 24 hours)
-- and must choose a new one before using the app.
ALTER TABLE users ADD COLUMN IF NOT EXISTS passcode_must_change BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN IF NOT EXISTS passcode_reset_expires TIMESTAMPTZ;

-- Returns: part or all of a purchase refunded by the store (or by staff).
-- The refund comes off the customer's unpaid payments, last ones first. If they already paid more
-- than is left, Tamarind owes them the difference (ledger account payable:user:<id>) until staff pay it back.
ALTER TABLE plans ADD COLUMN IF NOT EXISTS refunded_cents INTEGER NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS refunds (
  id              SERIAL PRIMARY KEY,
  plan_id         INTEGER NOT NULL REFERENCES plans(id),
  amount_cents    INTEGER NOT NULL CHECK (amount_cents > 0),
  fee_back_cents  INTEGER NOT NULL DEFAULT 0,   -- part of our fee given back to the store
  interest_cents  INTEGER NOT NULL DEFAULT 0,   -- interest cancelled along with it
  owed_to_customer_cents INTEGER NOT NULL DEFAULT 0,
  reason          TEXT,
  by_actor        TEXT NOT NULL,                -- 'store:<loginId>' or 'admin:<id>'
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
DROP TRIGGER IF EXISTS refunds_no_change ON refunds;
CREATE TRIGGER refunds_no_change BEFORE UPDATE OR DELETE ON refunds
  FOR EACH ROW EXECUTE FUNCTION block_changes();

-- Admin staff logins have a role. Logins made before roles existed are owners.
--   owner:  everything, including Settings and adding or removing staff
--   staff:  day-to-day work (applications, payments, stores, employers), but not Settings or staff
--   viewer: can look at everything but change nothing
ALTER TABLE admins ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'owner';
ALTER TABLE admins DROP CONSTRAINT IF EXISTS admins_role_check;
ALTER TABLE admins ADD CONSTRAINT admins_role_check CHECK (role IN ('owner','staff','viewer'));
ALTER TABLE admins ADD COLUMN IF NOT EXISTS active BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE admins ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMPTZ;

-- Salary deduction authority: when and how the customer agreed (shown to their employer as proof).
ALTER TABLE users ADD COLUMN IF NOT EXISTS salary_deduction_since TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS salary_deduction_signature TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS salary_deduction_ip TEXT;
-- Customers who chose it at sign-up before this existed: their signed account terms are the authority.
UPDATE users u SET
  salary_deduction_since = COALESCE((SELECT a.accepted_at FROM agreements a WHERE a.user_id=u.id AND a.kind='account' ORDER BY a.id LIMIT 1), u.created_at),
  salary_deduction_signature = COALESCE((SELECT a.signature FROM agreements a WHERE a.user_id=u.id AND a.kind='account' ORDER BY a.id LIMIT 1), u.full_name),
  salary_deduction_ip = (SELECT a.ip FROM agreements a WHERE a.user_id=u.id AND a.kind='account' ORDER BY a.id LIMIT 1)
 WHERE u.salary_deduction AND u.salary_deduction_since IS NULL;

-- How each payment was made (for receipts and the employer portal):
-- salary_deduction, bank_transfer, in_person, cash, other or app.
ALTER TABLE installments ADD COLUMN IF NOT EXISTS paid_via TEXT;
UPDATE installments i SET paid_via = s.via
  FROM (SELECT DISTINCT ON (ref_id) ref_id, regexp_replace(memo, '^.*[(:]([a-z_]+)\)$', '\1') AS via
          FROM ledger_entries WHERE ref_type='installment' AND memo ~ '\(([a-z_0-9:]+)\)$' ORDER BY ref_id, id) s
 WHERE s.ref_id=i.id AND i.status='paid' AND i.paid_via IS NULL;

-- Employer portal (/employer): the employer's payroll staff see their employees on salary deduction,
-- download each pay date's list, and tell Tamarind when they've sent the money.
CREATE TABLE IF NOT EXISTS employer_logins (
  id             SERIAL PRIMARY KEY,
  employer_id    INTEGER NOT NULL REFERENCES employers(id),
  name           TEXT NOT NULL,
  email          TEXT NOT NULL UNIQUE,
  password_hash  TEXT NOT NULL,
  active         BOOLEAN NOT NULL DEFAULT true,
  last_login_at  TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- "We've sent the money": the employer lists the payments they deducted. Staff check the money
-- arrived, then confirm it (those payments are marked paid) or say it wasn't found.
CREATE TABLE IF NOT EXISTS employer_remittances (
  id               SERIAL PRIMARY KEY,
  employer_id      INTEGER NOT NULL REFERENCES employers(id),
  login_id         INTEGER REFERENCES employer_logins(id),
  pay_date         DATE NOT NULL,
  installment_ids  INTEGER[] NOT NULL,
  amount_cents     INTEGER NOT NULL CHECK (amount_cents > 0),
  reference        TEXT,
  note             TEXT,
  status           TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','confirmed','rejected')),
  received_cents   INTEGER,
  review_note      TEXT,
  reviewed_by      INTEGER REFERENCES admins(id),
  reviewed_at      TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_remittances_employer ON employer_remittances(employer_id, status);
