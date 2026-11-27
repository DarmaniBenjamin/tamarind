// Payment reminders by text, sent by the hourly job in index.js between 9am and 6pm Grenada time:
//  - two days before a payment is due
//  - once, when a payment is missed (the card is frozen at the same time)
// Each is sent at most once per payment. Nothing is sent until SMS_PROVIDER is set in .env.
import { q } from '../db.js';
import { sendSms, smsProvider } from './notify.js';

const ec = (c) => `EC$${(c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const day = (d) => new Date(`${String(d).slice(0, 10)}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
const grenadaHour = () => Number(new Date().toLocaleString('en-US', { timeZone: 'America/Grenada', hour: 'numeric', hourCycle: 'h23' }));

export async function sendReminders({ force = false } = {}) {
  if (!smsProvider()) return { sent: 0, skipped: 'no SMS provider' };
  const hour = grenadaHour();
  if (!force && (hour < 9 || hour >= 18)) return { sent: 0, skipped: 'outside 9am-6pm' };

  let sent = 0;
  const { rows: due } = await q(
    `SELECT i.id, i.amount_cents, i.due_date, u.phone, split_part(u.full_name, ' ', 1) AS first, u.salary_deduction, m.name AS store
       FROM installments i JOIN plans p ON p.id=i.plan_id JOIN users u ON u.id=p.user_id JOIN merchants m ON m.id=p.merchant_id
      WHERE i.status='due' AND i.reminder_sent_at IS NULL
        AND i.due_date BETWEEN (now() AT TIME ZONE 'America/Grenada')::date AND (now() AT TIME ZONE 'America/Grenada')::date + 2
        AND u.status NOT IN ('blocked','closed')
      ORDER BY i.id LIMIT 200`
  );
  for (const i of due) {
    const how = i.salary_deduction ? 'It will be taken from your salary.' : 'Pay in the Tamarind app.';
    try {
      await sendSms(i.phone, `Hi ${i.first}, your Tamarind payment of ${ec(i.amount_cents)} for ${i.store} is due ${day(i.due_date)}. ${how}`);
      await q('UPDATE installments SET reminder_sent_at=now() WHERE id=$1', [i.id]);
      sent += 1;
    } catch (e) {
      console.error(`[reminders] payment ${i.id}:`, e.message);
      break; // the gateway is probably down; try again next hour
    }
  }

  const { rows: late } = await q(
    `SELECT i.id, i.amount_cents, u.phone, split_part(u.full_name, ' ', 1) AS first, m.name AS store
       FROM installments i JOIN plans p ON p.id=i.plan_id JOIN users u ON u.id=p.user_id JOIN merchants m ON m.id=p.merchant_id
      WHERE i.status='late' AND i.late_notice_sent_at IS NULL AND u.status NOT IN ('blocked','closed')
        AND i.due_date >= (now() AT TIME ZONE 'America/Grenada')::date - 14  -- not old ones from before texts were set up
      ORDER BY i.id LIMIT 200`
  );
  for (const i of late) {
    try {
      await sendSms(i.phone, `Hi ${i.first}, your Tamarind payment of ${ec(i.amount_cents)} for ${i.store} was missed, so your card is paused. Pay it in the app to use your card again.`);
      await q('UPDATE installments SET late_notice_sent_at=now() WHERE id=$1', [i.id]);
      sent += 1;
    } catch (e) {
      console.error(`[reminders] late notice ${i.id}:`, e.message);
      break;
    }
  }
  return { sent };
}
