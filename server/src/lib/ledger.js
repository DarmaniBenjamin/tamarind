import { randomUUID } from 'node:crypto';
import { publish } from './events.js';

// Post one balanced transaction to the ledger.
// lines: [{ account, debit, credit }] in cents. Throws if debits != credits.
export async function post(client, lines, { refType, refId, memo } = {}) {
  const debits = lines.reduce((s, l) => s + (l.debit || 0), 0);
  const credits = lines.reduce((s, l) => s + (l.credit || 0), 0);
  if (debits !== credits || debits === 0) {
    throw new Error(`Unbalanced ledger entry: debits ${debits} != credits ${credits}`);
  }
  const txnId = randomUUID();
  for (const l of lines) {
    await client.query(
      `INSERT INTO ledger_entries (txn_id, account, debit_cents, credit_cents, ref_type, ref_id, memo)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [txnId, l.account, l.debit || 0, l.credit || 0, refType || null, refId || null, memo || null]
    );
  }
  return txnId;
}

// Every audited action is also sent as a live update (to the customer it concerns and to admins).
export async function audit(client, actor, action, details) {
  await client.query(
    'INSERT INTO audit_log (actor, action, details) VALUES ($1,$2,$3)',
    [actor, action, details ? JSON.stringify(details) : null]
  );
  // Logins and photo views are recorded but not broadcast (a view must not trigger reloads).
  if (['login', 'admin_login', 'store_login', 'employer_login', 'id_photo_viewed', 'agreement_viewed', 'payroll_list_downloaded'].includes(action)) return;

  let userId = details?.userId || (actor.startsWith('user:') ? Number(actor.slice(5)) : null);
  if (!userId && details?.planId) {
    const { rows: [p] } = await client.query('SELECT user_id FROM plans WHERE id=$1', [details.planId]);
    userId = p?.user_id;
  }
  if (!userId && details?.installmentId) {
    const { rows: [p] } = await client.query(
      'SELECT p.user_id FROM installments i JOIN plans p ON p.id=i.plan_id WHERE i.id=$1', [details.installmentId]
    );
    userId = p?.user_id;
  }
  const event = { userId, action };
  if (client.afterCommit) client.afterCommit.push(() => publish(event));
  else publish(event);
}
