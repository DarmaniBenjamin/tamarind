import pg from 'pg';
import 'dotenv/config';

// Return DATE columns as plain 'YYYY-MM-DD' strings (no timezone shifting).
pg.types.setTypeParser(1082, (v) => v);

export const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });

export const q = (text, params) => pool.query(text, params);

// Run fn inside a single transaction; rolls back on any error.
// Anything pushed to client.afterCommit runs only once the data is saved (used for live updates).
export async function tx(fn) {
  const client = await pool.connect();
  client.afterCommit = [];
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    for (const job of client.afterCommit) {
      try { job(); } catch (e) { console.error('afterCommit failed', e); }
    }
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.afterCommit = [];
    client.release();
  }
}
