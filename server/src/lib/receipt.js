// Payment receipts: a PDF for every payment Tamarind received. Customers download theirs in the app,
// staff from the customer's page in the admin portal.
import PDFDocument from 'pdfkit';
import { q } from '../db.js';
import { INK, MUTED, brandHeader, dashed, ec, fileSafe, longDate } from './payroll.js';

const fail = (status, message) => Object.assign(new Error(message), { status });

export const PAID_VIA = {
  salary_deduction: 'Salary deduction',
  bank_transfer: 'Bank transfer',
  in_person: 'Paid in person',
  cash: 'Cash',
  other: 'Other',
  app: 'Tamarind app',
};
export const receiptNumber = (id) => `R-${String(id).padStart(6, '0')}`;

// One paid payment, with the plan and customer it belongs to.
export async function loadReceipt(installmentId, userId = null) {
  const { rows: [r] } = await q(
    `SELECT i.id, i.seq, i.amount_cents, i.paid_at, i.paid_via, i.status,
            p.id AS plan_id, p.amount_cents AS plan_amount, p.term_months, p.created_at AS plan_created,
            (SELECT COUNT(*)::int FROM installments x WHERE x.plan_id=p.id) AS count,
            (SELECT COALESCE(SUM(x.amount_cents), 0)::int FROM installments x WHERE x.plan_id=p.id AND x.status<>'paid') AS remaining,
            m.name AS store, u.id AS user_id, u.full_name, u.phone
       FROM installments i JOIN plans p ON p.id=i.plan_id JOIN merchants m ON m.id=p.merchant_id JOIN users u ON u.id=p.user_id
      WHERE i.id=$1`, [installmentId]
  );
  if (!r || (userId && r.user_id !== userId)) throw fail(404, 'Payment not found');
  if (r.status !== 'paid' || r.amount_cents === 0 || !r.paid_at) throw fail(400, 'There is no receipt for this payment');
  return r;
}

export function sendReceiptPdf(res, r) {
  const number = receiptNumber(r.id);
  const pdf = new PDFDocument({ size: 'LETTER', margins: { top: 64, bottom: 64, left: 64, right: 64 },
    info: { Title: `Tamarind receipt ${number}`, Author: 'Tamarind' } });
  res.set({
    'Content-Type': 'application/pdf',
    'Content-Disposition': `attachment; filename="Tamarind-Receipt-${number}-${fileSafe(r.full_name)}.pdf"`,
    'Cache-Control': 'private, no-store',
  });
  pdf.pipe(res);
  const left = 64;
  const width = pdf.page.width - 128;

  brandHeader(pdf);
  pdf.font('Helvetica-Bold').fontSize(17).fillColor(INK).text('Payment receipt');
  pdf.font('Helvetica').fontSize(10).fillColor(MUTED).text(`Receipt ${number}  |  ${longDate(r.paid_at)}`);
  pdf.moveDown(1.4);

  pdf.font('Helvetica').fontSize(10).fillColor(MUTED).text('Amount received');
  pdf.font('Helvetica-Bold').fontSize(30).fillColor(INK).text(ec(r.amount_cents));
  pdf.moveDown(1);

  const payment = r.term_months ? `Payment ${r.seq} of ${r.count}` : `Payment ${r.seq + 1} of ${r.count + 1}`;
  const rows = [
    ['Received from', `${r.full_name}  |  +1 ${dashed(r.phone)}`],
    ['Date received', new Date(r.paid_at).toLocaleString('en-US', {
      timeZone: 'America/Grenada', year: 'numeric', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit',
    }) + ' (Grenada time)'],
    ['Paid by', PAID_VIA[r.paid_via] || 'Recorded by Tamarind'],
    ['For', `${r.store} purchase of ${ec(r.plan_amount)} on ${longDate(r.plan_created)}`],
    ['Payment', `${payment}${r.term_months ? ' (monthly plan)' : ''}`],
    ['Left to pay on this purchase', r.remaining ? ec(r.remaining) : 'Nothing. This purchase is paid in full.'],
    ['Plan number', String(r.plan_id)],
  ];
  pdf.moveTo(left, pdf.y).lineTo(left + width, pdf.y).lineWidth(0.5).strokeColor('#dcdaf0').stroke();
  pdf.moveDown(0.6);
  for (const [k, v] of rows) {
    const y = pdf.y;
    pdf.font('Helvetica').fontSize(9.5).fillColor(MUTED).text(k, left, y + 1, { width: 170 });
    pdf.font('Helvetica').fontSize(10.5).fillColor(INK).text(v, left + 178, y, { width: width - 178 });
    pdf.y = Math.max(pdf.y, y + 14) + 6;
  }
  pdf.moveTo(left, pdf.y).lineTo(left + width, pdf.y).lineWidth(0.5).strokeColor('#dcdaf0').stroke();
  pdf.moveDown(1.2);
  pdf.font('Helvetica').fontSize(9).fillColor(MUTED).text(
    'Thank you for your payment. Keep this receipt for your records. If anything on it looks wrong, contact Tamarind and quote the receipt number.',
    left, pdf.y, { width });
  pdf.end();
}
