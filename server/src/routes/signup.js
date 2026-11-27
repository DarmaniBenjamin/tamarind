// New customer sign-up: check the phone number, send a code, take the application.
// Applications start as 'pending' and wait for staff approval in the admin portal.
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { randomInt } from 'node:crypto';
import { q, tx } from '../db.js';
import { sign } from '../auth.js';
import { audit } from '../lib/ledger.js';
import { normalizePhone, weakPasscode } from './api.js';
import { sendEmail, sendSms } from '../lib/notify.js';
import { getSettings } from '../lib/settings.js';
import { ACCOUNT_TERMS, ACCOUNT_HASH, checkSignature, recordSignature } from '../lib/agreement.js';

const r = Router();
const wrap = (fn) => (req, res, next) => fn(req, res).catch(next);
const fail = (status, message) => Object.assign(new Error(message), { status });
const demo = () => process.env.DEMO_MODE !== 'false';

export const PARISHES = ['St. George', 'St. Andrew', 'St. David', 'St. Patrick', 'St. Mark', 'St. John', 'Carriacou & Petite Martinique'];
export const ID_TYPES = ['national_id', 'passport', 'drivers_licence'];

const validPhone = (p) => /^\d{10}$/.test(p);

// Is this number already a customer? Decides between "enter passcode" and "sign up".
r.post('/check', wrap(async (req, res) => {
  const phone = normalizePhone(req.body.phone);
  if (!validPhone(phone)) throw fail(400, 'Enter a 10-digit phone number');
  const { rows: [u] } = await q('SELECT 1 FROM users WHERE phone=$1', [phone]);
  res.json({ exists: !!u });
}));

// ---- One-time codes (kept in memory), sent by text or, if the customer prefers, by email ----
const codes = new Map(); // phone -> { code, expires, tries, sentAt, sentCount, windowStart }

const validEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);

r.post('/otp', wrap(async (req, res) => {
  const phone = normalizePhone(req.body.phone);
  if (!validPhone(phone)) throw fail(400, 'Enter a 10-digit phone number');
  const byEmail = req.body.channel === 'email';
  const email = String(req.body.email || '').trim().toLowerCase();
  if (byEmail && !validEmail(email)) throw fail(400, 'Enter a valid email address');
  const now = Date.now();
  const prev = codes.get(phone);
  if (prev && now - prev.sentAt < 30e3) throw fail(429, 'Wait 30 seconds before asking for another code');
  const windowStart = prev && now - prev.windowStart < 60 * 60e3 ? prev.windowStart : now;
  const sentCount = windowStart === prev?.windowStart ? prev.sentCount + 1 : 1;
  if (sentCount > 5) throw fail(429, 'Too many codes. Try again in an hour.');

  const code = String(randomInt(100000, 1000000));
  codes.set(phone, { code, expires: now + 10 * 60e3, tries: 0, sentAt: now, sentCount, windowStart });
  const text = `Your Tamarind code is ${code}. It expires in 10 minutes. Never share it with anyone.`;
  try {
    if (byEmail) await sendEmail(email, `Your Tamarind code: ${code}`, text);
    else await sendSms(phone, text);
  } catch (e) {
    console.error(`[sign-up] could not send code to ${byEmail ? email : phone}:`, e.message);
    codes.set(phone, { ...codes.get(phone), sentAt: 0 }); // let them try again straight away
    throw fail(502, byEmail ? "We couldn't send the email. Check the address or try a text." : "We couldn't send the text. Try again, or get the code by email.");
  }
  res.json({ sent: true, channel: byEmail ? 'email' : 'sms', ...(demo() ? { demoCode: code } : {}) });
}));

function checkCode(phone, code) {
  const entry = codes.get(phone);
  if (!entry || entry.expires < Date.now()) throw fail(400, 'That code has expired. Ask for a new one.');
  if (entry.tries >= 5) throw fail(429, 'Too many wrong codes. Ask for a new one.');
  if (String(code) !== entry.code) {
    entry.tries += 1;
    throw fail(400, 'Wrong code');
  }
}

r.post('/verify', wrap(async (req, res) => {
  checkCode(normalizePhone(req.body.phone), req.body.code);
  res.json({ ok: true });
}));

// Account terms shown during sign-up. They must be signed before the account is created.
r.get('/terms', (_req, res) => res.json({ ...ACCOUNT_TERMS, sha256: ACCOUNT_HASH }));

// Employer list for the sign-up form.
r.get('/employers', wrap(async (_req, res) => {
  const { rows } = await q('SELECT id, name FROM employers WHERE active ORDER BY name');
  res.json(rows);
}));

const ageOn = (dob, today = new Date()) => {
  const d = new Date(dob + 'T12:00:00');
  let age = today.getFullYear() - d.getFullYear();
  const m = today.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && today.getDate() < d.getDate())) age -= 1;
  return age;
};

// Submit the application.
r.post('/signup', wrap(async (req, res) => {
  const b = req.body || {};
  const phone = normalizePhone(b.phone);
  if (!validPhone(phone)) throw fail(400, 'Enter a 10-digit phone number');
  // The texted code is only checked when it's switched on in admin Settings.
  if ((await getSettings()).phoneCodes) checkCode(phone, b.code);

  const first = String(b.firstName || '').trim();
  const last = String(b.lastName || '').trim();
  if (first.length < 2 || last.length < 2) throw fail(400, 'Enter your first and last name');
  const email = String(b.email || '').trim().toLowerCase();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw fail(400, 'Check your email address');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(b.dob || ''))) throw fail(400, 'Enter your date of birth');
  if (ageOn(b.dob) < 18) throw fail(400, 'You must be 18 or older to apply');
  if (ageOn(b.dob) > 100) throw fail(400, 'Check your date of birth');
  if (!PARISHES.includes(b.parish)) throw fail(400, 'Choose your parish');
  if (!ID_TYPES.includes(b.idType)) throw fail(400, 'Choose an ID type');
  const idNumber = String(b.idNumber || '').trim().toUpperCase();
  if (!/^[A-Z0-9-]{5,20}$/.test(idNumber)) throw fail(400, 'Check your ID number');

  let employerId = null;
  let employerOther = null;
  if (b.employerId) {
    const { rows: [e] } = await q('SELECT id FROM employers WHERE id=$1 AND active', [Number(b.employerId)]);
    if (!e) throw fail(400, 'Choose your employer');
    employerId = e.id;
  } else {
    employerOther = String(b.employerOther || '').trim().slice(0, 120);
    if (employerOther.length < 2) throw fail(400, 'Tell us where you work');
  }
  const income = Math.round(Number(b.monthlyIncome) * 100);
  if (!Number.isFinite(income) || income < 50000 || income > 10_000_000) throw fail(400, 'Enter your monthly income (at least EC$500)');
  const salaryDeduction = !!b.salaryDeduction && !!employerId; // only possible with a partner employer
  if (!/^\d{4}$/.test(String(b.passcode || ''))) throw fail(400, 'Choose a 4-digit passcode');
  if (weakPasscode(String(b.passcode))) throw fail(400, 'Choose a harder passcode');
  const fullName = `${first} ${last}`;
  checkSignature('account', b.terms, fullName);

  const hash = await bcrypt.hash(String(b.passcode), 10);
  const user = await tx(async (c) => {
    const { rows: [exists] } = await c.query('SELECT 1 FROM users WHERE phone=$1', [phone]);
    if (exists) throw fail(400, 'This number already has an account. Log in instead.');
    const { rows: [u] } = await c.query(
      `INSERT INTO users (full_name, phone, email, passcode_hash, status, employer_id, employer_other, salary_deduction,
                          date_of_birth, parish, id_type, id_number, monthly_income_cents, agreed_terms_at)
       VALUES ($1,$2,$3,$4,'pending',$5,$6,$7,$8,$9,$10,$11,$12,now()) RETURNING id, full_name`,
      [fullName, phone, email || null, hash, employerId, employerOther, salaryDeduction,
        b.dob, b.parish, b.idType, idNumber, income]
    );
    await recordSignature(c, { userId: u.id, kind: 'account', signature: b.terms.signature, req });
    // The signed account terms include the salary deduction authority (section 4).
    if (salaryDeduction) {
      await c.query('UPDATE users SET salary_deduction_since=now(), salary_deduction_signature=$2, salary_deduction_ip=$3 WHERE id=$1',
        [u.id, String(b.terms.signature).trim().replace(/\s+/g, ' '), req.ip]);
    }
    await audit(c, `user:${u.id}`, 'terms_accepted', { userId: u.id, version: ACCOUNT_TERMS.version });
    await audit(c, `user:${u.id}`, 'application_submitted', { userId: u.id });
    return u;
  });
  codes.delete(phone);
  res.json({ token: sign(user.id), name: first });
}));

export default r;
