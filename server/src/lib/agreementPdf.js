// Signed agreement as a PDF: the exact text the customer saw, then the signature record.
import PDFDocument from 'pdfkit';

const VIOLET = '#5a44f0';
const INK = '#14132a';
const MUTED = '#6b6990';

const when = (d) => new Date(d).toLocaleString('en-US', {
  timeZone: 'America/Grenada', year: 'numeric', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit',
}) + ' (Grenada time)';

export const pdfFileName = (row, user) => {
  const kind = { account: 'Account-Terms', plan: 'Monthly-Plan-Agreement' }[row.kind] || 'Cardholder-Agreement';
  const name = user.full_name.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return `Tamarind-${kind}-${name}-${new Date(row.accepted_at).toLocaleDateString('en-CA', { timeZone: 'America/Grenada' })}.pdf`;
};

// Writes the PDF to an HTTP response.
export function sendAgreementPdf(res, { row, doc, verified, user }) {
  const pdf = new PDFDocument({ size: 'LETTER', margins: { top: 64, bottom: 64, left: 64, right: 64 }, bufferPages: true,
    info: { Title: doc ? doc.title : 'Agreement', Author: 'Tamarind', Subject: `Signed by ${row.signature}` } });
  res.set({
    'Content-Type': 'application/pdf',
    'Content-Disposition': `attachment; filename="${pdfFileName(row, user)}"`,
    'Cache-Control': 'private, no-store',
  });
  pdf.pipe(res);
  const width = pdf.page.width - 128;

  // Header
  pdf.font('Helvetica-Bold').fontSize(20).fillColor(INK).text('tamarind', { continued: true }).fillColor(VIOLET).text('.');
  pdf.moveDown(0.8);
  pdf.font('Helvetica-Bold').fontSize(17).fillColor(INK).text(doc ? doc.title : 'Agreement');
  pdf.font('Helvetica').fontSize(10).fillColor(MUTED)
    .text(`Version ${row.version}  |  Signed by ${user.full_name}, +1 ${user.phone}`);
  pdf.moveDown(1);

  // Body
  if (!doc) {
    pdf.font('Helvetica').fontSize(11).fillColor('#b00020').text('The text for this version is not on file.');
  } else {
    pdf.font('Helvetica').fontSize(10.5).fillColor(INK).text(doc.intro, { width, lineGap: 2 });
    for (const s of doc.sections) {
      pdf.moveDown(0.9);
      pdf.font('Helvetica-Bold').fontSize(11.5).fillColor(INK).text(s.heading, { width });
      pdf.moveDown(0.3);
      for (const para of s.body) {
        pdf.font('Helvetica').fontSize(10.5).fillColor(INK).text(para, { width, lineGap: 2 });
        pdf.moveDown(0.4);
      }
    }
  }

  // Signature record, kept together on one page
  if (pdf.y > pdf.page.height - 64 - 230) pdf.addPage();
  pdf.moveDown(1.2);
  const top = pdf.y;
  const rows = [
    ['Signed by (typed name)', row.signature],
    ['Account holder', `${user.full_name}  |  +1 ${user.phone}`],
    ['Date and time signed', when(row.accepted_at)],
    ['Internet address (IP)', row.ip && row.ip !== 'seed' ? row.ip : 'Not recorded'],
    ['Device', row.user_agent || 'Not recorded'],
    ['Document version', row.version],
    ['Fingerprint (SHA-256)', row.text_sha256],
    ['Record number', String(row.id)],
  ];
  const left = 80;
  const labelW = 140;
  const valueX = left + labelW + 8;
  const valueW = width - 32 - labelW - 8;
  pdf.font('Helvetica-Bold').fontSize(12).fillColor(VIOLET).text('Electronic signature record', left, top + 14);
  pdf.moveDown(0.5);
  for (const [k, v] of rows) {
    const y = pdf.y;
    pdf.font('Helvetica').fontSize(8.5).fillColor(MUTED).text(k, left, y + 1, { width: labelW });
    pdf.font('Helvetica').fontSize(9.5).fillColor(INK).text(v, valueX, y, { width: valueW });
    pdf.y = Math.max(pdf.y, y + 12) + 3;
  }
  pdf.moveDown(0.4);
  pdf.font('Helvetica-Oblique').fontSize(8.5).fillColor(MUTED).text(
    verified
      ? 'Signed electronically in the Tamarind app by typing the full name above. The fingerprint matches the text in this document, which shows it is exactly what was signed.'
      : 'Warning: the stored text does not match its fingerprint. Contact your administrator.',
    left, pdf.y, { width: width - 32 }
  );
  const bottom = pdf.y + 14;
  pdf.roundedRect(64, top, width, bottom - top, 10).lineWidth(1).strokeColor('#c9c2ff').stroke();

  // Page numbers
  const range = pdf.bufferedPageRange();
  for (let i = 0; i < range.count; i += 1) {
    pdf.switchToPage(i);
    pdf.page.margins.bottom = 0; // let the footer sit below the text area without starting a new page
    pdf.font('Helvetica').fontSize(8).fillColor(MUTED)
      .text(`${doc ? doc.title : 'Agreement'}  |  Page ${i + 1} of ${range.count}`, 64, pdf.page.height - 44, { width, align: 'center', lineBreak: false });
  }
  pdf.end();
}
