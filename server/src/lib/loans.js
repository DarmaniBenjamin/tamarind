import { getSettings } from './settings.js';
import { post, audit } from './ledger.js';

export const DOWN_PAYMENT_PCT = 25;   // paid at the till
export const INSTALLMENTS = 3;        // then 3 more payments ("pay in 4")
export const DAYS_BETWEEN = 14;       // every 2 weeks (lines up with biweekly paydays)

function addDays(date, days) {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

// Split a purchase into a down payment plus equal installments (last one absorbs rounding).
export function buildSchedule(amountCents, start = new Date()) {
  const down = Math.round((amountCents * DOWN_PAYMENT_PCT) / 100);
  const rest = amountCents - down;
  const each = Math.floor(rest / INSTALLMENTS);
  const rows = [];
  for (let i = 1; i <= INSTALLMENTS; i++) {
    const amount = i === INSTALLMENTS ? rest - each * (INSTALLMENTS - 1) : each;
    rows.push({ seq: i, dueDate: addDays(start, DAYS_BETWEEN * i), amount });
  }
  return { down, rows };
}

// What the customer can still spend = limit minus everything they still owe.
export async function purchasingPower(client, userId) {
  const { rows: [u] } = await client.query('SELECT credit_limit_cents FROM users WHERE id=$1', [userId]);
  const { rows: [o] } = await client.query(
    `SELECT COALESCE(SUM(i.amount_cents),0)::int AS owed
       FROM installments i JOIN plans p ON p.id = i.plan_id
      WHERE p.user_id=$1 AND i.status <> 'paid'`,
    [userId]
  );
  return Math.max(0, u.credit_limit_cents - o.owed);
}

// Called when a card is swiped. Returns { approved, reason?, planId? }.
// This is the logic a real issuer (Marqeta, Lithic) would call over a webhook.
// The store portal also sends the card's expiry and CVV, which must match.
export async function authorize(client, { cardNumber, merchantId, amountCents, expiry, cvv, storeLoginId = null }) {
  const decline = async (reason, card, userId) => {
    await client.query(
      `INSERT INTO authorizations (card_id, user_id, merchant_id, amount_cents, approved, decline_reason, store_login_id)
       VALUES ($1,$2,$3,$4,false,$5,$6)`,
      [card?.id || null, userId || null, merchantId, amountCents, reason, storeLoginId]
    );
    return { approved: false, reason };
  };

  if (!Number.isInteger(amountCents) || amountCents < 1000) return decline('Minimum purchase is EC$10');

  const { rows: [card] } = await client.query(
    'SELECT * FROM cards WHERE number=$1 FOR UPDATE', [cardNumber]
  );
  if (!card) return decline('Card not found');
  if (expiry !== undefined && String(expiry).replace(/\s/g, '') !== card.expiry) return decline('Card details don\'t match', card, card.user_id);
  if (cvv !== undefined && String(cvv).trim() !== card.cvv) return decline('Card details don\'t match', card, card.user_id);
  if (card.status !== 'active') return decline('Card is frozen', card, card.user_id);

  const { rows: [user] } = await client.query('SELECT * FROM users WHERE id=$1 FOR UPDATE', [card.user_id]);
  if (user.status !== 'approved') return decline('Account not approved', card, user.id);
  if (!user.id_verified_at) return decline('ID not verified', card, user.id);

  const { rows: [late] } = await client.query(
    `SELECT 1 FROM installments i JOIN plans p ON p.id=i.plan_id
      WHERE p.user_id=$1 AND i.status='late' LIMIT 1`, [user.id]
  );
  if (late) return decline('Payment overdue', card, user.id);

  const power = await purchasingPower(client, user.id);
  if (amountCents > power) return decline('Over purchasing power', card, user.id);

  const { rows: [merchant] } = await client.query('SELECT * FROM merchants WHERE id=$1', [merchantId]);
  if (!merchant) return decline('Unknown merchant', card, user.id);
  if (!merchant.active) return decline('Store is not active', card, user.id);

  // Approved: create the plan and its schedule.
  const { down, rows } = buildSchedule(amountCents);
  const { merchantFeePct } = await getSettings(client); // set on the admin Settings page
  const fee = Math.round((amountCents * Number(merchantFeePct)) / 100);
  const { rows: [plan] } = await client.query(
    `INSERT INTO plans (user_id, merchant_id, amount_cents, down_payment_cents, installments, merchant_fee_cents)
     VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
    [user.id, merchant.id, amountCents, down, rows.length, fee]
  );
  for (const r of rows) {
    await client.query(
      'INSERT INTO installments (plan_id, seq, due_date, amount_cents) VALUES ($1,$2,$3,$4)',
      [plan.id, r.seq, r.dueDate, r.amount]
    );
  }

  const ref = { refType: 'plan', refId: plan.id };
  // 1. Customer now owes the full amount; merchant is owed amount minus our fee.
  await post(client, [
    { account: `receivable:user:${user.id}`, debit: amountCents },
    { account: `payable:merchant:${merchant.id}`, credit: amountCents - fee },
    { account: 'revenue:merchant_fees', credit: fee },
  ], { ...ref, memo: `Purchase at ${merchant.name}` });
  // 2. Customer pays the down payment to the store at the till, so we owe the store that much less.
  //    The rest is paid to the store later (admin portal: Stores > Record payout).
  await post(client, [
    { account: `payable:merchant:${merchant.id}`, debit: down },
    { account: `receivable:user:${user.id}`, credit: down },
  ], { ...ref, memo: 'Down payment taken by the store' });

  await client.query(
    `INSERT INTO authorizations (card_id, user_id, merchant_id, amount_cents, approved, plan_id, store_login_id)
     VALUES ($1,$2,$3,$4,true,$5,$6)`,
    [card.id, user.id, merchant.id, amountCents, plan.id, storeLoginId]
  );
  await audit(client, `card:${card.id}`, 'purchase_approved', { planId: plan.id, amountCents, merchant: merchant.name, userId: user.id });
  return { approved: true, planId: plan.id, downCents: down, feeCents: fee, customer: user.full_name.split(' ')[0] };
}

// Record a payment on one installment.
export async function payInstallment(client, { installmentId, userId, source = 'app' }) {
  const { rows: [inst] } = await client.query(
    `SELECT i.*, p.user_id FROM installments i JOIN plans p ON p.id=i.plan_id
      WHERE i.id=$1 FOR UPDATE OF i`, [installmentId]
  );
  if (!inst || (userId && inst.user_id !== userId)) throw Object.assign(new Error('Payment not found'), { status: 404 });
  if (inst.status === 'paid') throw Object.assign(new Error('Already paid'), { status: 400 });

  await client.query(`UPDATE installments SET status='paid', paid_at=now() WHERE id=$1`, [inst.id]);
  await post(client, [
    { account: 'cash', debit: inst.amount_cents },
    { account: `receivable:user:${inst.user_id}`, credit: inst.amount_cents },
  ], { refType: 'installment', refId: inst.id, memo: `Installment ${inst.seq} (${source})` });

  // Update the plan status.
  const { rows: [left] } = await client.query(
    `SELECT COUNT(*) FILTER (WHERE status<>'paid')::int AS open,
            COUNT(*) FILTER (WHERE status='late')::int AS late
       FROM installments WHERE plan_id=$1`, [inst.plan_id]
  );
  const status = left.open === 0 ? 'completed' : left.late > 0 ? 'late' : 'active';
  await client.query('UPDATE plans SET status=$2 WHERE id=$1', [inst.plan_id, status]);

  // Unfreeze the card once nothing is overdue anywhere.
  const { rows: [anyLate] } = await client.query(
    `SELECT 1 FROM installments i JOIN plans p ON p.id=i.plan_id
      WHERE p.user_id=$1 AND i.status='late' LIMIT 1`, [inst.user_id]
  );
  if (!anyLate) {
    await client.query(
      `UPDATE cards SET status='active', frozen_reason=NULL
        WHERE user_id=$1 AND status='frozen' AND frozen_reason='late_payment'`, [inst.user_id]
    );
  }
  await audit(client, source === 'app' ? `user:${inst.user_id}` : source, 'installment_paid', { installmentId: inst.id });
  return { planStatus: status };
}

// Daily job: mark missed payments late and freeze those customers' cards.
export async function markLate(client) {
  const { rows } = await client.query(
    `UPDATE installments SET status='late'
      WHERE status='due' AND due_date < CURRENT_DATE
      RETURNING plan_id`
  );
  const planIds = [...new Set(rows.map(r => r.plan_id))];
  for (const id of planIds) {
    const { rows: [p] } = await client.query(
      `UPDATE plans SET status='late' WHERE id=$1 RETURNING user_id`, [id]
    );
    await client.query(
      `UPDATE cards SET status='frozen', frozen_reason='late_payment' WHERE user_id=$1 AND status='active'`, [p.user_id]
    );
    await audit(client, 'system', 'payment_late_card_frozen', { planId: id, userId: p.user_id });
  }
  return planIds.length;
}
