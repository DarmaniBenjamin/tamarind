// Sending texts and emails. Which service is used is set in .env, so it can be changed
// without touching code:
//
//   SMS_PROVIDER=android   Your own Android phone running the free "SMS Gateway for Android" app.
//     SMS_GATEWAY_URL      Cloud mode (default): https://api.sms-gate.app/3rdparty/v1/messages
//                          Local mode: http://<phone's IP>:8080/message
//     SMS_GATEWAY_USER     Username shown in the app
//     SMS_GATEWAY_PASS     Password shown in the app
//
//   SMS_PROVIDER=twilio    Paid, per message.
//     TWILIO_SID, TWILIO_TOKEN, TWILIO_FROM (the Twilio number, e.g. +14735550100)
//
//   No SMS_PROVIDER        Texts are only written to the server log (fine for testing).
//
//   Email (optional, used for sign-up codes by email):
//     SMTP_HOST, SMTP_PORT (587), SMTP_USER, SMTP_PASS, MAIL_FROM ("Tamarind <you@gmail.com>")
//     With Gmail: SMTP_HOST=smtp.gmail.com and an App Password (Google account > Security).
import nodemailer from 'nodemailer';

const env = (k) => (process.env[k] || '').trim();

export function smsProvider() {
  const p = env('SMS_PROVIDER').toLowerCase();
  if (p === 'android' && env('SMS_GATEWAY_USER') && env('SMS_GATEWAY_PASS')) return 'android';
  if (p === 'twilio' && env('TWILIO_SID') && env('TWILIO_TOKEN') && env('TWILIO_FROM')) return 'twilio';
  return null;
}
export const emailReady = () => !!(env('SMTP_HOST') && env('SMTP_USER') && env('SMTP_PASS'));

// 4735551234 -> +14735551234 (Grenada and other NANP numbers).
export const e164 = (phone) => {
  const d = String(phone).replace(/\D/g, '');
  return d.length === 10 ? `+1${d}` : `+${d}`;
};

const withTimeout = (ms) => {
  const c = new AbortController();
  setTimeout(() => c.abort(), ms).unref?.();
  return c.signal;
};

// Throws if the text could not be handed to the provider.
export async function sendSms(phone, text) {
  const to = e164(phone);
  const provider = smsProvider();
  if (!provider) {
    console.log(`[sms not sent: no SMS_PROVIDER] to ${to}: ${text}`);
    return { provider: 'log' };
  }
  if (provider === 'android') {
    const url = env('SMS_GATEWAY_URL') || 'https://api.sms-gate.app/3rdparty/v1/messages';
    const auth = Buffer.from(`${env('SMS_GATEWAY_USER')}:${env('SMS_GATEWAY_PASS')}`).toString('base64');
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Basic ${auth}` },
      body: JSON.stringify({ textMessage: { text }, phoneNumbers: [to] }),
      signal: withTimeout(15000),
    });
    if (!res.ok) throw new Error(`SMS gateway answered ${res.status}: ${(await res.text()).slice(0, 200)}`);
    return { provider };
  }
  const sid = env('TWILIO_SID');
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Authorization: `Basic ${Buffer.from(`${sid}:${env('TWILIO_TOKEN')}`).toString('base64')}`,
    },
    body: new URLSearchParams({ To: to, From: env('TWILIO_FROM'), Body: text }),
    signal: withTimeout(15000),
  });
  if (!res.ok) throw new Error(`Twilio answered ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return { provider };
}

let transport;
export async function sendEmail(to, subject, text) {
  if (!emailReady()) {
    console.log(`[email not sent: no SMTP settings] to ${to}: ${subject} / ${text}`);
    return { provider: 'log' };
  }
  transport ||= nodemailer.createTransport({
    host: env('SMTP_HOST'),
    port: Number(env('SMTP_PORT') || 587),
    secure: Number(env('SMTP_PORT')) === 465,
    auth: { user: env('SMTP_USER'), pass: env('SMTP_PASS') },
    connectionTimeout: 15000,
  });
  await transport.sendMail({ from: env('MAIL_FROM') || env('SMTP_USER'), to, subject, text });
  return { provider: 'smtp' };
}
