import { randomUUID } from 'node:crypto';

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

export async function audit(client, actor, action, details) {
  await client.query(
    'INSERT INTO audit_log (actor, action, details) VALUES ($1,$2,$3)',
    [actor, action, details ? JSON.stringify(details) : null]
  );
}
