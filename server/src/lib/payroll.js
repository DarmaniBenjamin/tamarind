// Salary deductions: the list an employer takes from pay on each pay date (as a PDF or spreadsheet),
// and each employee's signed salary deduction authority. Used by the admin portal and the employer portal.
import PDFDocument from 'pdfkit';
import { q } from '../db.js';

const fail = (status, message) => Object.assign(new Error(message), { status });
export const INK = '#14132a';
export const MUTED = '#6b6990';
export const VIOLET = '#5a44f0';

// Today in Grenada as YYYY-MM-DD.
export const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Grenada' });
// DATE columns come back as 'YYYY-MM-DD' strings (db.js); older code may pass a Date.
export const isoDay = (d) => (d instanceof Date
  ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  : String(d).slice(0, 10));
export const ec = (c) => `EC$${(c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const dashed = (p) => String(p).replace(/^(\d{3})(\d{3})(\d{4})$/, '$1-$2-$3');
export const fileSafe = (s) => s.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '');
export const longDate = (d) => new Date(String(d).length === 10 ? `${d}T12:00:00` : d)
  .toLocaleDateString('en-US', { timeZone: 'America/Grenada', year: 'numeric', month: 'long', day: 'numeric' });

export function brandHeader(pdf) {
  pdf.font('Helvetica-Bold').fontSize(20).fillColor(INK).text('tamarind', { continued: true }).fillColor(VIOLET).text('.');
  pdf.moveDown(0.6);
}

// Everything the employer should take from pay on (or before) the pay date: every unpaid payment
// of customers who signed up for salary deduction, due on or before that date (overdue ones too).
// Payments the employer has already said they sent (waiting for Tamarind to check) are marked sent.
export async function payrollList(employerId, through) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(through) || Number.isNaN(Date.parse(through))) throw fail(400, 'Choose a pay date');
  const { rows: [employer] } = await q('SELECT id, name, pay_cycle, contact_name, phone, email FROM employers WHERE id=$1', [employerId]);
  if (!employer) throw fail(404, 'Employer not found');
  const { rows } = await q(
    `SELECT i.id, i.amount_cents, i.due_date, i.status, i.seq, p.id AS plan_id,
            m.name AS store,
            u.id AS user_id, u.full_name, u.phone,
            CASE WHEN u.id_number IS NULL THEN NULL ELSE RIGHT(u.id_number, 4) END AS id_last4,
            (SELECT r.id FROM employer_remittances r WHERE r.status='pending' AND i.id = ANY(r.installment_ids) LIMIT 1) AS sent_in
       FROM installments i
       JOIN plans p ON p.id=i.plan_id
       JOIN users u ON u.id=p.user_id
       JOIN merchants m ON m.id=p.merchant_id
      WHERE u.employer_id=$1 AND u.salary_deduction AND i.status<>'paid' AND i.amount_cents > 0 AND i.due_date <= $2::date
      ORDER BY u.full_name, i.due_date, i.id`, [employerId, through]
  );
  const people = [];
  for (const row of rows) {
    let p = people.find((x) => x.user_id === row.user_id);
    if (!p) people.push(p = { user_id: row.user_id, full_name: row.full_name, phone: row.phone, id_last4: row.id_last4, total_cents: 0, items: [] });
    p.total_cents += row.amount_cents;
    p.items.push({ id: row.id, amount_cents: row.amount_cents, due_date: isoDay(row.due_date), status: row.status, store: row.store, sent_in: row.sent_in });
  }
  const total = people.reduce((s, p) => s + p.total_cents, 0);
  return { employer, through, people, total_cents: total, count: rows.length };
}

export const payrollFileName = (list, ext) => `Tamarind-Deductions-${fileSafe(list.employer.name)}-${list.through}.${ext}`;

// Spreadsheet for the employer's payroll person (opens in Excel / Google Sheets).
export function payrollCsv(list) {
  const cell = (v) => {
    const s = String(v ?? '');
    const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; // stop spreadsheet formulas
    return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const lines = [['Employee', 'Phone', 'ID ending', 'Amount to deduct (EC$)', 'Payments included'].map(cell).join(',')];
  for (const p of list.people) {
    lines.push([p.full_name, dashed(p.phone), p.id_last4 || '', (p.total_cents / 100).toFixed(2),
      p.items.map((i) => `${i.store} due ${isoDay(i.due_date)}${i.status === 'late' ? ' (overdue)' : ''}`).join('; ')].map(cell).join(','));
  }
  lines.push(['Total', '', '', (list.total_cents / 100).toFixed(2), ''].map(cell).join(','));
  return '﻿' + lines.join('\r\n') + '\r\n';
}

export function sendPayrollCsv(res, list) {
  res.set({
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="${payrollFileName(list, 'csv')}"`,
    'Cache-Control': 'private, no-store',
  });
  res.send(payrollCsv(list));
}

// Printable deduction list for the employer.
export function sendPayrollPdf(res, list, { payTo } = {}) {
  const pdf = new PDFDocument({ size: 'LETTER', margins: { top: 56, bottom: 56, left: 56, right: 56 },
    info: { Title: `Salary deductions - ${list.employer.name}`, Author: 'Tamarind' } });
  res.set({
    'Content-Type': 'application/pdf',
    'Content-Disposition': `attachment; filename="${payrollFileName(list, 'pdf')}"`,
    'Cache-Control': 'private, no-store',
  });
  pdf.pipe(res);
  const left = 56;
  const width = pdf.page.width - 112;

  brandHeader(pdf);
  pdf.font('Helvetica-Bold').fontSize(16).fillColor(INK).text('Salary deductions');
  pdf.font('Helvetica').fontSize(10.5).fillColor(MUTED)
    .text(`${list.employer.name}  |  Pay date ${longDate(list.through)}  |  Prepared ${longDate(new Date())}`);
  pdf.moveDown(0.6);
  pdf.font('Helvetica').fontSize(10).fillColor(INK).text(
    'Please deduct the amounts below from these employees\' pay, as they agreed in writing when they signed up with Tamarind, '
    + 'and send the total to Tamarind. Contact us if an employee has left or the amount cannot be deducted.', { width, lineGap: 2 });
  if (payTo) {
    pdf.moveDown(0.5);
    pdf.font('Helvetica-Bold').fontSize(10).fillColor(INK).text('Send the money to:', { width });
    pdf.font('Helvetica').fontSize(10).fillColor(INK).text(payTo, { width, lineGap: 1 });
  }
  pdf.moveDown(1);

  const cols = [
    { label: 'Employee', w: 0.34 }, { label: 'Phone', w: 0.18 }, { label: 'ID ending', w: 0.12 },
    { label: 'Payments', w: 0.14, right: true }, { label: 'Deduct', w: 0.22, right: true },
  ];
  const row = (cells, { bold = false, color = INK, line = true } = {}) => {
    if (pdf.y > pdf.page.height - 90) pdf.addPage();
    const y = pdf.y;
    let x = left;
    pdf.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(10).fillColor(color);
    cells.forEach((c, i) => {
      const w = cols[i].w * width;
      pdf.text(c, x + 4, y, { width: w - 8, align: cols[i].right ? 'right' : 'left', lineBreak: false, ellipsis: true });
      x += w;
    });
    pdf.y = y + 20;
    if (line) pdf.moveTo(left, pdf.y - 5).lineTo(left + width, pdf.y - 5).lineWidth(0.5).strokeColor('#dcdaf0').stroke();
  };
  row(cols.map((c) => c.label), { bold: true, color: MUTED });
  if (!list.people.length) {
    pdf.font('Helvetica').fontSize(10.5).fillColor(MUTED).text('Nothing to deduct for this pay date.', left + 4, pdf.y + 4);
    pdf.moveDown(1);
  }
  for (const p of list.people) {
    row([p.full_name, dashed(p.phone), p.id_last4 ? `...${p.id_last4}` : '-', String(p.items.length), ec(p.total_cents)]);
  }
  pdf.moveDown(0.2);
  row(['Total', '', '', String(list.count), ec(list.total_cents)], { bold: true, line: false });
  pdf.moveDown(2);
  pdf.font('Helvetica').fontSize(9).fillColor(MUTED).text(
    'This list is confidential. It contains personal information shared under the customers\' signed salary deduction consent.',
    left, pdf.y, { width });
  pdf.end();
}

// ---- Salary deduction authority: proof for the employer that the employee agreed ----

export async function deductionAuthority(userId) {
  const { rows: [u] } = await q(
    `SELECT u.id, u.full_name, u.phone, u.status, u.salary_deduction, u.salary_deduction_since, u.salary_deduction_signature, u.salary_deduction_ip,
            CASE WHEN u.id_number IS NULL THEN NULL ELSE RIGHT(u.id_number, 4) END AS id_last4,
            e.id AS employer_id, e.name AS employer
       FROM users u LEFT JOIN employers e ON e.id=u.employer_id WHERE u.id=$1`, [userId]
  );
  if (!u) throw fail(404, 'Customer not found');
  if (!u.salary_deduction || !u.employer_id || !u.salary_deduction_since) throw fail(404, 'Salary deduction is not on for this customer');
  return u;
}

export const AUTHORITY_TEXT = (a) => [
  `I, ${a.full_name}, authorise my employer, ${a.employer}, to deduct from my pay each payment I owe Tamarind under my Tamarind payment plans, on or after its due date, and to send those amounts to Tamarind.`,
  'Tamarind will give my employer a list of the amounts to deduct before each pay date. This authority covers every plan I have with Tamarind and continues until everything I owe is paid.',
  'If I leave this job, I will tell Tamarind, and my remaining payments will be collected another way.',
];

export function sendDeductionAuthorityPdf(res, a) {
  const pdf = new PDFDocument({ size: 'LETTER', margins: { top: 64, bottom: 64, left: 64, right: 64 },
    info: { Title: `Salary deduction authority - ${a.full_name}`, Author: 'Tamarind' } });
  res.set({
    'Content-Type': 'application/pdf',
    'Content-Disposition': `attachment; filename="Tamarind-Salary-Deduction-Authority-${fileSafe(a.full_name)}.pdf"`,
    'Cache-Control': 'private, no-store',
  });
  pdf.pipe(res);
  const width = pdf.page.width - 128;
  brandHeader(pdf);
  pdf.font('Helvetica-Bold').fontSize(17).fillColor(INK).text('Salary deduction authority');
  pdf.font('Helvetica').fontSize(10).fillColor(MUTED).text(`${a.full_name}  |  ${a.employer}`);
  pdf.moveDown(1.2);
  for (const para of AUTHORITY_TEXT(a)) {
    pdf.font('Helvetica').fontSize(11).fillColor(INK).text(para, { width, lineGap: 2.5 });
    pdf.moveDown(0.7);
  }
  pdf.moveDown(0.8);
  const top = pdf.y;
  const left = 80;
  const rows = [
    ['Employee', a.full_name],
    ['Phone', `+1 ${dashed(a.phone)}`],
    ['ID number ending', a.id_last4 ? `...${a.id_last4}` : 'Not recorded'],
    ['Employer', a.employer],
    ['Signed by (typed name)', a.salary_deduction_signature || a.full_name],
    ['Date signed', new Date(a.salary_deduction_since).toLocaleString('en-US', {
      timeZone: 'America/Grenada', year: 'numeric', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit',
    }) + ' (Grenada time)'],
    ['Internet address (IP)', a.salary_deduction_ip && a.salary_deduction_ip !== 'seed' ? a.salary_deduction_ip : 'Not recorded'],
  ];
  pdf.font('Helvetica-Bold').fontSize(12).fillColor(VIOLET).text('Electronic signature record', left, top + 14);
  pdf.moveDown(0.5);
  for (const [k, v] of rows) {
    const y = pdf.y;
    pdf.font('Helvetica').fontSize(8.5).fillColor(MUTED).text(k, left, y + 1, { width: 130 });
    pdf.font('Helvetica').fontSize(9.5).fillColor(INK).text(v, left + 138, y, { width: width - 32 - 138 });
    pdf.y = Math.max(pdf.y, y + 12) + 3;
  }
  pdf.moveDown(0.4);
  pdf.font('Helvetica-Oblique').fontSize(8.5).fillColor(MUTED).text(
    'Given electronically in the Tamarind app by typing the full name above, as part of the customer\'s signed Tamarind agreements. '
    + 'Tamarind keeps the full signed agreements and can provide a copy on request.', left, pdf.y, { width: width - 32 });
  const bottom = pdf.y + 14;
  pdf.roundedRect(64, top, width, bottom - top, 10).lineWidth(1).strokeColor('#c9c2ff').stroke();
  pdf.end();
}
