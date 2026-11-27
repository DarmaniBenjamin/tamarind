// Add/edit forms for partner stores and employers (shown in a Sheet).
import { useState } from 'react';
import { Spinner } from '../ui.jsx';

export const STORE_COLORS = ['#2F6BFF', '#E3A008', '#D9467A', '#E8590C', '#12B886', '#7048E8', '#0CA678', '#A6774A', '#6C5CF5'];
export const PAY_CYCLES = [['weekly', 'Weekly'], ['biweekly', 'Every 2 weeks'], ['semimonthly', 'Twice a month'], ['monthly', 'Monthly']];

function Field({ label, hint, children }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

const fromStore = (s = {}) => ({
  name: s.name || '', category: s.category || '', offer: s.offer || 'Pay in 4, interest-free', color: s.color || STORE_COLORS[0],
  contactName: s.contact_name || '', phone: s.phone || '', email: s.email || '', payoutDetails: s.payout_details || '',
});

export function StoreForm({ store, onSave, busy, error }) {
  const [f, setF] = useState(fromStore(store));
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <form className="partner-form" onSubmit={(e) => { e.preventDefault(); onSave(f); }}>
      <Field label="Store name"><input className="input" value={f.name} onChange={set('name')} autoFocus={!store} maxLength={80} required /></Field>
      <div className="field-row">
        <Field label="Type of store"><input className="input" value={f.category} onChange={set('category')} placeholder="e.g. Electronics" maxLength={40} /></Field>
        <Field label="Colour">
          <span className="swatches" role="radiogroup" aria-label="Colour">
            {STORE_COLORS.map((c) => (
              <button type="button" key={c} role="radio" aria-checked={f.color === c} aria-label={c}
                className={'swatch' + (f.color === c ? ' on' : '')} style={{ background: c }} onClick={() => setF({ ...f, color: c })} />
            ))}
          </span>
        </Field>
      </div>
      <Field label="Offer shown to customers"><input className="input" value={f.offer} onChange={set('offer')} maxLength={80} /></Field>
      <div className="field-row">
        <Field label="Contact person"><input className="input" value={f.contactName} onChange={set('contactName')} maxLength={80} /></Field>
        <Field label="Phone"><input className="input" value={f.phone} onChange={set('phone')} inputMode="tel" maxLength={30} /></Field>
      </div>
      <Field label="Email"><input className="input" type="email" value={f.email} onChange={set('email')} maxLength={120} /></Field>
      <Field label="Pay the store to" hint="Bank, branch and account number. Only you see this.">
        <input className="input" value={f.payoutDetails} onChange={set('payoutDetails')} placeholder="e.g. Republic Bank, St. George's, 1234567" maxLength={300} />
      </Field>
      {error && <p className="error">{error}</p>}
      <button className="btn-primary" disabled={busy || f.name.trim().length < 2}>{busy ? <Spinner /> : store ? 'Save changes' : 'Add store'}</button>
    </form>
  );
}

const fromEmployer = (e = {}) => ({
  name: e.name || '', payCycle: e.pay_cycle || 'monthly', contactName: e.contact_name || '', phone: e.phone || '', email: e.email || '',
});

export function EmployerForm({ employer, onSave, busy, error }) {
  const [f, setF] = useState(fromEmployer(employer));
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <form className="partner-form" onSubmit={(e) => { e.preventDefault(); onSave(f); }}>
      <Field label="Employer name"><input className="input" value={f.name} onChange={set('name')} autoFocus={!employer} maxLength={80} required /></Field>
      <Field label="Staff are paid">
        <select className="input" value={f.payCycle} onChange={set('payCycle')}>
          {PAY_CYCLES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </Field>
      <Field label="Payroll contact"><input className="input" value={f.contactName} onChange={set('contactName')} maxLength={80} placeholder="Who you send the deduction list to" /></Field>
      <div className="field-row">
        <Field label="Phone"><input className="input" value={f.phone} onChange={set('phone')} inputMode="tel" maxLength={30} /></Field>
        <Field label="Email"><input className="input" type="email" value={f.email} onChange={set('email')} maxLength={120} /></Field>
      </div>
      {error && <p className="error">{error}</p>}
      <button className="btn-primary" disabled={busy || f.name.trim().length < 2}>{busy ? <Spinner /> : employer ? 'Save changes' : 'Add employer'}</button>
    </form>
  );
}

// Refund part or all of a purchase (used by staff and by stores).
export function RefundForm({ sale, maxCents, busy, error, onSubmit, note }) {
  const [amount, setAmount] = useState((maxCents / 100).toFixed(2));
  const [reason, setReason] = useState('');
  const cents = Math.round(Number(amount) * 100) || 0;
  return (
    <form className="partner-form" onSubmit={(e) => { e.preventDefault(); onSubmit({ amount, reason }); }}>
      <p className="muted">{sale}. Up to <b>EC${(maxCents / 100).toFixed(2)}</b> can be refunded.</p>
      <div className="field-row">
        <Field label="Amount to refund (EC$)">
          <input className="input" inputMode="decimal" autoFocus value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ''))} />
        </Field>
        <Field label="Reason (optional)">
          <input className="input" value={reason} maxLength={120} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Item returned" />
        </Field>
      </div>
      {note && <p className="muted small">{note}</p>}
      {error && <p className="error">{error}</p>}
      <button className="btn-primary" disabled={busy || cents <= 0 || cents > maxCents}>{busy ? <Spinner /> : `Refund EC$${(cents / 100).toFixed(2)}`}</button>
    </form>
  );
}
