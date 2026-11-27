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

  // source is 'app', 'salary_deduction' or '<actor>:<method>', e.g. 'admin:2:bank_transfer'.
  const via = String(source).split(':').pop();
  await client.query(`UPDATE installments SET status='paid', paid_at=now(), paid_via=$2 WHERE id=$1`,
    [inst.id, ['salary_deduction', 'bank_transfer', 'in_person', 'cash', 'other'].includes(via) ? via : 'app']);
  // A customer's "I've paid" for this payment is settled too, however the payment was recorded.
  await client.query(
    `UPDATE payment_reports SET status='confirmed', reviewed_at=now() WHERE installment_id=$1 AND status='pending'`, [inst.id]
  );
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

// Refund part or all of a purchase (a return). amountCents is the part of the purchase price refunded.
//  - Our fee on that part goes back to the store, and any interest on it is cancelled.
//  - The customer's unpaid payments go down, last ones first. Payments that reach EC$0 are closed.
//  - If the customer already paid more than is left, Tamarind owes them the rest (payable:user:<id>).
//  - The store owes us the refunded amount minus the fee given back; it comes off their next payout.
export async function refundPlan(client, { planId, amountCents, reason = null, actor }) {
  const fail = (m) => Object.assign(new Error(m), { status: 400 });
  const { rows: [plan] } = await client.query(
    `SELECT p.*, m.name AS merchant FROM plans p JOIN merchants m ON m.id=p.merchant_id WHERE p.id=$1 FOR UPDATE OF p`, [planId]
  );
  if (!plan) throw Object.assign(new Error('Purchase not found'), { status: 404 });
  const left = plan.amount_cents - plan.refunded_cents;
  if (!Number.isInteger(amountCents) || amountCents <= 0) throw fail('Enter the amount to refund');
  if (amountCents > left) throw fail(`You can refund at most EC$${(left / 100).toFixed(2)} on this purchase`);

  const share = (cents) => Math.round((cents * amountCents) / plan.amount_cents);
  const feeBack = share(plan.merchant_fee_cents);
  const interest = share(plan.interest_cents || 0);
  let reduce = amountCents + interest; // comes off what the customer still owes

  const { rows: open } = await client.query(
    `SELECT id, amount_cents FROM installments WHERE plan_id=$1 AND status<>'paid' ORDER BY seq DESC FOR UPDATE`, [planId]
  );
  for (const i of open) {
    if (reduce <= 0) break;
    const cut = Math.min(reduce, i.amount_cents);
    const rest = i.amount_cents - cut;
    await client.query(
      `UPDATE installments SET amount_cents=$2, status=CASE WHEN $2=0 THEN 'paid' ELSE status END,
              paid_at=CASE WHEN $2=0 THEN now() ELSE paid_at END WHERE id=$1`, [i.id, rest]
    );
    if (rest === 0) {
      await client.query(`UPDATE payment_reports SET status='confirmed', reviewed_at=now() WHERE installment_id=$1 AND status='pending'`, [i.id]);
    }
    reduce -= cut;
  }
  const owedToCustomer = reduce; // already paid by the customer: Tamarind gives it back
  const lessDebt = amountCents + interest - owedToCustomer;

  const ref = { refType: 'plan', refId: plan.id, memo: `Refund at ${plan.merchant}${reason ? ` (${reason})` : ''}` };
  const lines = [
    { account: `payable:merchant:${plan.merchant_id}`, debit: amountCents - feeBack },
    { account: 'revenue:merchant_fees', debit: feeBack },
    { account: 'revenue:interest', debit: interest },
    { account: `receivable:user:${plan.user_id}`, credit: lessDebt },
    { account: `payable:user:${plan.user_id}`, credit: owedToCustomer },
  ].filter((l) => (l.debit || l.credit) > 0);
  await post(client, lines, ref);

  await client.query('UPDATE plans SET refunded_cents=refunded_cents+$2 WHERE id=$1', [plan.id, amountCents]);
  const { rows: [r] } = await client.query(
    `INSERT INTO refunds (plan_id, amount_cents, fee_back_cents, interest_cents, owed_to_customer_cents, reason, by_actor)
     VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`, [plan.id, amountCents, feeBack, interest, owedToCustomer, reason, actor]
  );

  // Plan status, and unfreeze the card if nothing is overdue any more.
  const { rows: [st] } = await client.query(
    `SELECT COUNT(*) FILTER (WHERE status<>'paid')::int AS open, COUNT(*) FILTER (WHERE status='late')::int AS late
       FROM installments WHERE plan_id=$1`, [plan.id]
  );
  await client.query('UPDATE plans SET status=$2 WHERE id=$1', [plan.id, st.open === 0 ? 'completed' : st.late > 0 ? 'late' : 'active']);
  const { rows: [anyLate] } = await client.query(
    `SELECT 1 FROM installments i JOIN plans p ON p.id=i.plan_id WHERE p.user_id=$1 AND i.status='late' LIMIT 1`, [plan.user_id]
  );
  if (!anyLate) {
    await client.query(
      `UPDATE cards SET status='active', frozen_reason=NULL WHERE user_id=$1 AND status='frozen' AND frozen_reason='late_payment'`, [plan.user_id]
    );
  }
  await audit(client, actor, 'purchase_refunded', {
    userId: plan.user_id, planId: plan.id, refundId: r.id, amountCents, owedToCustomerCents: owedToCustomer, merchant: plan.merchant,
  });
  return { refundId: r.id, amountCents, owedToCustomerCents: owedToCustomer, feeBackCents: feeBack };
}
