// Business settings changed from the admin portal (Settings page). Stored in the settings table;
// anything not saved yet uses the defaults below.
import { q } from '../db.js';

export const DEFAULTS = {
  monthlyPlansEnabled: true,   // customers can switch purchases to 3-24 monthly payments
  interestEnabled: false,      // charge interest on new monthly plans (Pay in 4 is always interest-free)
  monthlyRatePct: 1,           // interest per month, % of the amount being paid over time
  merchantFeePct: Number(process.env.MERCHANT_FEE_PERCENT || 5), // what stores pay you per purchase
  phoneCodes: false,           // text a code at sign-up to prove the number is theirs (needs SMS set up)
  payBank: '',                 // bank transfer details shown to customers (bank, account name, number)
  payInPerson: '',             // where customers can pay in person (address, hours)
  supportContact: '',          // phone/WhatsApp customers contact (shown e.g. for a forgotten passcode)
};

// Limits for what can be saved.
export const LIMITS = { monthlyRatePct: [0.1, 10], merchantFeePct: [0, 20] };

export async function getSettings(client) {
  const run = client ? (t, p) => client.query(t, p) : q;
  const { rows } = await run('SELECT key, value FROM settings');
  const s = { ...DEFAULTS };
  for (const r of rows) if (r.key in DEFAULTS) s[r.key] = r.value;
  return s;
}

// The interest rate new monthly plans get right now.
export const effectiveRate = (s) => (s.interestEnabled ? Number(s.monthlyRatePct) : 0);
