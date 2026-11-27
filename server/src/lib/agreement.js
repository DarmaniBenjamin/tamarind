// The cardholder agreement customers must accept before their card is issued.
// TEMPLATE: have a Grenadian attorney review and finalise this text before going live.
// When the text changes, change VERSION too. Every acceptance stores the version and a
// SHA-256 fingerprint of the exact text, so you can prove what each customer agreed to.
import { createHash } from 'node:crypto';

export const VERSION = '2026-11-v2-draft'; // v2: longer monthly plans with interest

export const AGREEMENT = {
  version: VERSION,
  title: 'Tamarind Cardholder and Credit Agreement',
  intro: 'Please read this agreement carefully. It explains how your Tamarind Card and payment plans work, what you owe, and what happens if you do not pay. By accepting it you enter a legally binding agreement with Tamarind.',
  sections: [
    {
      heading: '1. Who this agreement is between',
      body: [
        'This agreement is between you (the "customer") and Tamarind (the "lender", "we", "us"). It applies to your Tamarind Card and every purchase you make with it.',
      ],
    },
    {
      heading: '2. How purchases work',
      body: [
        'When you pay with your Tamarind Card at a partner store, we pay the store the full price on your behalf. You then repay us in instalments.',
        'Unless your plan says otherwise, you pay 25% of the purchase price at the time of purchase and the remaining 75% in three equal payments, one every 14 days.',
        'Each purchase is a separate plan. Your plans and due dates are shown in the app under Manage.',
        'For bigger purchases you may be offered the choice to switch to monthly payments over up to 24 months instead. A monthly plan has its own agreement, which shows the interest and every payment before you accept it.',
      ],
    },
    {
      heading: '3. Your spending limit',
      body: [
        'We set your spending limit based on the information you gave us and your payment history. Your available purchasing power is your limit minus everything you still owe.',
        'We may raise or lower your limit at any time. We will show the change in the app.',
      ],
    },
    {
      heading: '4. Interest and fees',
      body: [
        'Pay in 4 plans are interest-free. You repay the purchase price shown at checkout.',
        'Monthly plans charge interest. The interest, the total you will repay and the yearly rate are shown before you choose one, and are set out in that plan\'s agreement.',
        'If any other fee is introduced in future, we will tell you in advance and ask you to accept an updated agreement.',
      ],
    },
    {
      heading: '5. Paying on time',
      body: [
        'Payments are taken on their due date from your salary (if you chose salary deduction) or from the payment method you set up. You can pay early at any time.',
        'You must make sure enough money is available for each payment.',
      ],
    },
    {
      heading: '6. If you miss a payment',
      body: [
        'If a payment is not made on its due date, your card is frozen immediately and you cannot make new purchases until the overdue amount is paid.',
        'We will contact you to arrange payment. Missed payments may be reported to a licensed credit bureau and may affect your ability to get credit in future.',
        'If you do not pay, we may refer the debt for collection and take legal action to recover the full amount you owe, together with any costs the court allows.',
      ],
    },
    {
      heading: '7. Salary deduction',
      body: [
        'If you chose to pay from your salary, you authorise your employer to deduct each payment from your pay on payday and send it to us. This authority continues until everything you owe is paid. If you leave your job, the remaining payments will be collected from your other payment method.',
      ],
    },
    {
      heading: '8. Credit checks and reporting',
      body: [
        'You allow us to check your credit history with a licensed credit bureau and to report your payment history, both on-time and late payments.',
      ],
    },
    {
      heading: '9. Your identity and our records',
      body: [
        'You confirm that the information and identity documents you gave us are true and belong to you. Giving false information is a breach of this agreement and may be reported to the authorities.',
        'We keep your application, identity photos, this agreement and your payment records for as long as the law requires, and for as long as needed to recover any amount you owe.',
      ],
    },
    {
      heading: '10. Using and protecting your card',
      body: [
        'Your card is for your use only. Do not share your card details or passcode. Tell us immediately if your card or phone is lost or stolen, or if you see a purchase you did not make. You can freeze your card in the app at any time.',
      ],
    },
    {
      heading: '11. Ending this agreement',
      body: [
        'You may close your account at any time once everything you owe is paid. We may close or suspend your account if you break this agreement. Closing your account does not cancel any amount you still owe.',
      ],
    },
    {
      heading: '12. Law',
      body: [
        'This agreement is governed by the laws of Grenada, and the courts of Grenada have jurisdiction over any dispute.',
      ],
    },
  ],
};

export const HASH = createHash('sha256').update(JSON.stringify(AGREEMENT)).digest('hex');

// Earlier versions, kept so signatures made before a change can still be shown in full.
// Never edit these: their fingerprints must keep matching what customers signed.
const CARD_V1 = {
  version: '2026-11-v1-draft',
  title: 'Tamarind Cardholder and Credit Agreement',
  intro: 'Please read this agreement carefully. It explains how your Tamarind Card and payment plans work, what you owe, and what happens if you do not pay. By accepting it you enter a legally binding agreement with Tamarind.',
  sections: [
    {
      heading: '1. Who this agreement is between',
      body: [
        'This agreement is between you (the "customer") and Tamarind (the "lender", "we", "us"). It applies to your Tamarind Card and every purchase you make with it.',
      ],
    },
    {
      heading: '2. How purchases work',
      body: [
        'When you pay with your Tamarind Card at a partner store, we pay the store the full price on your behalf. You then repay us in instalments.',
        'Unless your plan says otherwise, you pay 25% of the purchase price at the time of purchase and the remaining 75% in three equal payments, one every 14 days.',
        'Each purchase is a separate plan. Your plans and due dates are shown in the app under Manage.',
      ],
    },
    {
      heading: '3. Your spending limit',
      body: [
        'We set your spending limit based on the information you gave us and your payment history. Your available purchasing power is your limit minus everything you still owe.',
        'We may raise or lower your limit at any time. We will show the change in the app.',
      ],
    },
    {
      heading: '4. Interest and fees',
      body: [
        'We do not charge interest on your plans. The amount you repay is the purchase price shown at checkout.',
        'If any fee is introduced in future, we will tell you in advance and ask you to accept an updated agreement.',
      ],
    },
    {
      heading: '5. Paying on time',
      body: [
        'Payments are taken on their due date from your salary (if you chose salary deduction) or from the payment method you set up. You can pay early at any time.',
        'You must make sure enough money is available for each payment.',
      ],
    },
    {
      heading: '6. If you miss a payment',
      body: [
        'If a payment is not made on its due date, your card is frozen immediately and you cannot make new purchases until the overdue amount is paid.',
        'We will contact you to arrange payment. Missed payments may be reported to a licensed credit bureau and may affect your ability to get credit in future.',
        'If you do not pay, we may refer the debt for collection and take legal action to recover the full amount you owe, together with any costs the court allows.',
      ],
    },
    {
      heading: '7. Salary deduction',
      body: [
        'If you chose to pay from your salary, you authorise your employer to deduct each payment from your pay on payday and send it to us. This authority continues until everything you owe is paid. If you leave your job, the remaining payments will be collected from your other payment method.',
      ],
    },
    {
      heading: '8. Credit checks and reporting',
      body: [
        'You allow us to check your credit history with a licensed credit bureau and to report your payment history, both on-time and late payments.',
      ],
    },
    {
      heading: '9. Your identity and our records',
      body: [
        'You confirm that the information and identity documents you gave us are true and belong to you. Giving false information is a breach of this agreement and may be reported to the authorities.',
        'We keep your application, identity photos, this agreement and your payment records for as long as the law requires, and for as long as needed to recover any amount you owe.',
      ],
    },
    {
      heading: '10. Using and protecting your card',
      body: [
        'Your card is for your use only. Do not share your card details or passcode. Tell us immediately if your card or phone is lost or stolen, or if you see a purchase you did not make. You can freeze your card in the app at any time.',
      ],
    },
    {
      heading: '11. Ending this agreement',
      body: [
        'You may close your account at any time once everything you owe is paid. We may close or suspend your account if you break this agreement. Closing your account does not cancel any amount you still owe.',
      ],
    },
    {
      heading: '12. Law',
      body: [
        'This agreement is governed by the laws of Grenada, and the courts of Grenada have jurisdiction over any dispute.',
      ],
    },
  ],
};

const LEGACY = {
  [createHash('sha256').update(JSON.stringify(CARD_V1)).digest('hex')]: CARD_V1,
};

// ---- Account terms: read and signed during sign-up, before the account is created ----
// TEMPLATE: have a Grenadian attorney review this too. Change ACCOUNT_VERSION when the text
// changes: existing customers are then asked to sign the new version the next time they open the app.
export const ACCOUNT_VERSION = '2026-11-v1-draft';

export const ACCOUNT_TERMS = {
  version: ACCOUNT_VERSION,
  title: 'Tamarind Account Terms and Consent',
  intro: 'These terms apply when you open a Tamarind account. Please read them carefully. Signing them creates a legally binding agreement between you and Tamarind. When you are approved, you will also sign a separate Cardholder and Credit Agreement before your card is issued.',
  sections: [
    {
      heading: '1. The information you give us',
      body: [
        'You confirm that everything in your application is true, complete and about you. You will tell us if your name, phone number, address, job or income changes.',
        'Giving false or misleading information is a breach of these terms. We may close your account and report it to the authorities.',
      ],
    },
    {
      heading: '2. Checking your identity',
      body: [
        'You agree to give us a photo of your ID and a photo of yourself, and allow us to check them with the issuing authority or a verification service. You cannot use a card until your identity is verified.',
      ],
    },
    {
      heading: '3. Credit checks and reporting',
      body: [
        'You allow us to check your credit history with a licensed credit bureau, now and while you have an account, and to report how you repay, both on-time and late payments.',
      ],
    },
    {
      heading: '4. Your employer',
      body: [
        'You allow us to contact your employer to confirm that you work there and what you earn.',
        'If you choose to pay from your salary, you authorise your employer to deduct your payments from your pay and send them to us. The full terms are in the Cardholder and Credit Agreement.',
      ],
    },
    {
      heading: '5. How we use and keep your information',
      body: [
        'We use your information to review your application, run your account, prevent fraud, collect what you owe and meet our legal obligations.',
        'We share it only where needed for those purposes: with credit bureaus, your employer (for salary deduction), identity verification services, debt collectors, lawyers, courts and regulators.',
        'We keep your application, ID photos, signed agreements and payment records for as long as the law requires, and for as long as needed to recover any amount you owe, even after your account is closed.',
      ],
    },
    {
      heading: '6. Contacting you',
      body: [
        'You agree that we may contact you by text message, phone call, email or WhatsApp about your application, your account, payments that are due and payments that are late.',
      ],
    },
    {
      heading: '7. Signing electronically',
      body: [
        'Typing your full name and tapping the sign button is your signature. It has the same legal effect as signing on paper. We record the date, time, your internet address and your device with your signature, and keep a copy of exactly what you signed.',
      ],
    },
    {
      heading: '8. Keeping your account safe',
      body: [
        'Keep your passcode secret and do not let anyone else use your account. You are responsible for activity on your account until you tell us it has been lost, stolen or used without your permission.',
      ],
    },
    {
      heading: '9. Approval and closing accounts',
      body: [
        'Sending an application does not mean it will be approved. We may decline an application, and we may block or close an account for fraud or a breach of these terms. Blocking or closing an account does not cancel any amount you owe.',
      ],
    },
    {
      heading: '10. Changes to these terms',
      body: [
        'We may update these terms. When we do, we will ask you to read and accept the new version before you can continue using the app.',
      ],
    },
    {
      heading: '11. Law',
      body: [
        'These terms are governed by the laws of Grenada, and the courts of Grenada have jurisdiction over any dispute.',
      ],
    },
  ],
};

export const ACCOUNT_HASH = createHash('sha256').update(JSON.stringify(ACCOUNT_TERMS)).digest('hex');

// Both documents, by kind.
export const DOCS = {
  account: { doc: ACCOUNT_TERMS, version: ACCOUNT_VERSION, hash: ACCOUNT_HASH, title: ACCOUNT_TERMS.title },
  card: { doc: AGREEMENT, version: VERSION, hash: HASH, title: AGREEMENT.title },
};

export const normName = (s) => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();
const fail = (status, message) => Object.assign(new Error(message), { status });

// Check a signature request against the current version of a document.
export function checkSignature(kind, { version, sha256, signature, read } = {}, fullName) {
  const d = DOCS[kind];
  if (!d) throw fail(400, 'Unknown document');
  if (version !== d.version || sha256 !== d.hash) throw fail(409, 'The document was updated. Please read the new version.');
  if (!read) throw fail(400, 'Please read the whole document first');
  if (normName(signature) !== normName(fullName)) throw fail(400, `Type your full name exactly as: ${fullName}`);
}

// Store a signature with an exact copy of the text that was signed. Never changed afterwards.
// Pass doc for documents made for one customer (like a monthly plan agreement).
export async function recordSignature(client, { userId, kind, signature, req, doc }) {
  const d = doc ? { doc, version: doc.version } : DOCS[kind];
  const content = JSON.stringify(d.doc);
  const hash = createHash('sha256').update(content).digest('hex');
  const { rows: [row] } = await client.query(
    `INSERT INTO agreements (user_id, kind, version, text_sha256, content, signature, ip, user_agent)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
    [userId, kind, d.version, hash, content, String(signature).trim().replace(/\s+/g, ' '),
      req ? req.ip : null, req ? String(req.headers['user-agent'] || '').slice(0, 300) : null]
  );
  return row.id;
}

// The text a stored signature refers to, checked against its fingerprint.
export function signedText(row) {
  if (row.content) {
    const ok = createHash('sha256').update(row.content).digest('hex') === row.text_sha256;
    return { doc: JSON.parse(row.content), verified: ok };
  }
  const d = DOCS[row.kind || 'card'];
  if (d && d.version === row.version && d.hash === row.text_sha256) return { doc: d.doc, verified: true };
  if (LEGACY[row.text_sha256]) return { doc: LEGACY[row.text_sha256], verified: true };
  return { doc: null, verified: false };
}
