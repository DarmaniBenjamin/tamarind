import { randomInt } from 'node:crypto';

// Demo card numbers start with 9999 so they can never be a real Visa/Mastercard.
// They still pass the Luhn check so the format behaves like a real card.
function luhnCheckDigit(digits) {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 0) { d *= 2; if (d > 9) d -= 9; }
    sum += d;
  }
  return String((10 - (sum % 10)) % 10);
}

export function newCardNumber() {
  let body = '9999';
  while (body.length < 15) body += randomInt(10);
  const now = new Date();
  const expiry = `${String(now.getMonth() + 1).padStart(2, '0')}/${String((now.getFullYear() + 4) % 100).padStart(2, '0')}`;
  return {
    number: body + luhnCheckDigit(body),
    expiry,
    cvv: String(randomInt(100, 1000)),
  };
}
