// Longer monthly plans (3 to 24 months) with interest, for bigger purchases.
// Every purchase starts as Pay in 4 (interest-free). Within CONVERT_DAYS, before the first payment,
// the customer can switch it to monthly payments. Interest is a fixed percentage of the amount
// still owed after the down payment, charged for each month of the plan (no compounding).
import { createHash } from 'node:crypto';

// The interest rate and whether monthly plans are offered come from the admin Settings page
// (lib/settings.js). A rate of 0 means the plan is interest-free.
export const CONVERT_DAYS = 7;

// Which terms are offered, and the smallest purchase (in cents) each needs.
export const TERMS = [
  { months: 3, minCents: 50000 },     // EC$500 and up
  { months: 6, minCents: 50000 },
  { months: 12, minCents: 100000 },   // EC$1,000 and up
  { months: 18, minCents: 200000 },   // EC$2,000 and up
  { months: 24, minCents: 200000 },
];

// Same maths as the landing page calculator. The last payment absorbs rounding.
export function quote(financedCents, months, ratePct) {
  const interest = Math.round(financedCents * (ratePct / 100) * months);
  const total = financedCents + interest;
  const each = Math.floor(total / months);
  const last = total - each * (months - 1);
  return { months, financedCents, interestCents: interest, totalCents: total, monthlyCents: each, lastCents: last, ratePct, aprPct: apr(financedCents, months, each, last) };
}

// Yearly rate (APR) of the payment stream, so customers can compare with a bank loan.
function apr(principal, months, each, last) {
  if (principal <= 0) return 0;
  const pv = (r) => {
    let v = 0;
    for (let k = 1; k <= months; k += 1) v += (k === months ? last : each) / (1 + r) ** k;
    return v;
  };
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 100; i += 1) {
    const mid = (lo + hi) / 2;
    if (pv(mid) > principal) lo = mid; else hi = mid;
  }
  return Math.round(((lo + hi) / 2) * 12 * 1000) / 10; // e.g. 22.4
}

export function addMonths(dateStr, n) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const target = new Date(Date.UTC(y, m - 1 + n, 1));
  const daysInMonth = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, daysInMonth));
  return target.toISOString().slice(0, 10);
}

// Today's date in Grenada, so schedules don't jump a day around midnight UTC.
export const todayInGrenada = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Grenada' });

export function schedule(q, start = todayInGrenada()) {
  return Array.from({ length: q.months }, (_, i) => ({
    seq: i + 1, dueDate: addMonths(start, i + 1), amount: i === q.months - 1 ? q.lastCents : q.monthlyCents,
  }));
}

// Can this plan be switched to monthly payments? plan includes installments; settings from getSettings().
export function eligibility(plan, settings) {
  if (!settings.monthlyPlansEnabled) return { eligible: false, reason: 'Monthly plans are not available right now.' };
  if (plan.term_months) return { eligible: false, reason: 'This purchase is already on a monthly plan.' };
  if (plan.status !== 'active') return { eligible: false, reason: 'Only active plans can be switched.' };
  const ageDays = (Date.now() - new Date(plan.created_at).getTime()) / 86400e3;
  if (ageDays > CONVERT_DAYS) return { eligible: false, reason: `Plans can be switched within ${CONVERT_DAYS} days of the purchase.` };
  if (plan.installments.some((i) => i.status !== 'due')) return { eligible: false, reason: 'Plans can only be switched before the first payment.' };
  const terms = TERMS.filter((t) => plan.amount_cents >= t.minCents);
  if (!terms.length) return { eligible: false, reason: `Monthly plans are for purchases of EC$${TERMS[0].minCents / 100} or more.` };
  return { eligible: true, terms };
}

const money = (c) => 'EC$' + (c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const day = (s) => new Date(s + 'T12:00:00').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });

// The agreement for one monthly plan, with this customer's exact numbers and dates.
export function planAgreement({ plan, merchant, q, rows }) {
  const doc = {
    version: 'plan-v1',
    title: 'Tamarind Monthly Plan Agreement',
    intro: `This agreement switches your purchase at ${merchant} from Pay in 4 to ${q.months} monthly payments. It adds to your Cardholder and Credit Agreement. Where the two differ for this purchase, this agreement applies.`,
    sections: [
      {
        heading: '1. Your purchase',
        body: [
          `Purchase at ${merchant} on ${new Date(plan.created_at).toLocaleDateString('en-US', { timeZone: 'America/Grenada', month: 'long', day: 'numeric', year: 'numeric' })}: ${money(plan.amount_cents)}.`,
          `Down payment already paid: ${money(plan.down_payment_cents)}. Amount you are paying over time: ${money(q.financedCents)}.`,
        ],
      },
      {
        heading: '2. Interest',
        body: q.interestCents > 0 ? [
          `Interest is ${q.ratePct}% of ${money(q.financedCents)} for each month of the plan, which is ${money(q.interestCents)} in total. It is fixed when you sign and does not compound or change.`,
          `The yearly rate (APR) of this plan is about ${q.aprPct}%.`,
        ] : [
          'This plan has no interest. You repay exactly the amount you are paying over time, and that will not change.',
        ],
      },
      {
        heading: '3. What you will pay',
        body: [
          `${q.months} monthly payments of ${money(q.monthlyCents)}${q.lastCents !== q.monthlyCents ? ` (the last one is ${money(q.lastCents)})` : ''}.`,
          q.interestCents > 0
            ? `Total you will repay from today: ${money(q.totalCents)} (${money(q.financedCents)} plus ${money(q.interestCents)} interest).`
            : `Total you will repay from today: ${money(q.totalCents)}.`,
          `First payment: ${day(rows[0].dueDate)}. Last payment: ${day(rows[rows.length - 1].dueDate)}.`,
        ],
      },
      {
        heading: '4. Payment schedule',
        body: rows.map((r) => `Payment ${r.seq}: ${day(r.dueDate)}, ${money(r.amount)}`),
      },
      {
        heading: '5. Paying early and missed payments',
        body: [
          'You can make any payment early. Paying early does not reduce the interest on this plan.',
          'If a payment is not made on its due date, your card is frozen until it is paid, and the rest of your Cardholder and Credit Agreement applies, including collection and legal action for any amount you do not pay.',
        ],
      },
      {
        heading: '6. Law',
        body: ['This agreement is governed by the laws of Grenada, and the courts of Grenada have jurisdiction over any dispute.'],
      },
    ],
  };
  return { doc, hash: createHash('sha256').update(JSON.stringify(doc)).digest('hex') };
}
