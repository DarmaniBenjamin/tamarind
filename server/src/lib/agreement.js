// The cardholder agreement customers must accept before their card is issued.
// TEMPLATE: have a Grenadian attorney review and finalise this text before going live.
// When the text changes, change VERSION too. Every acceptance stores the version and a
// SHA-256 fingerprint of the exact text, so you can prove what each customer agreed to.
import { createHash } from 'node:crypto';

export const VERSION = '2026-11-v1-draft';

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

export const HASH = createHash('sha256').update(JSON.stringify(AGREEMENT)).digest('hex');
