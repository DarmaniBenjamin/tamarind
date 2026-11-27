// Business settings: monthly plans, interest on/off and rate, store fee.
import { useEffect, useState } from 'react';
import { money } from '../api.js';
import { Icon, Skeleton, Spinner, Toast } from '../ui.jsx';
import { adminApi } from './adminApi.js';

// Same maths as the server (lib/longplans.js), for the live example.
function example(financed, months, ratePct) {
  const interest = Math.round(financed * (ratePct / 100) * months);
  const total = financed + interest;
  const each = Math.floor(total / months);
  const last = total - each * (months - 1);
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 60; i += 1) {
    const mid = (lo + hi) / 2;
    let pv = 0;
    for (let k = 1; k <= months; k += 1) pv += (k === months ? last : each) / (1 + mid) ** k;
    if (pv > financed) lo = mid; else hi = mid;
  }
  return { interest, total, each, apr: Math.round(lo * 12 * 1000) / 10 };
}

export default function Settings() {
  const [data, setData] = useState(null);
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState('');
  const [error, setError] = useState('');

  const load = () => adminApi('/settings').then((d) => { setData(d); setForm(d.settings); }).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  if (!form) return <><h1 className="admin-title">Settings</h1>{error ? <p className="error">{error}</p> : <Skeleton h={300} />}</>;

  const s = data.settings;
  const dirty = Object.keys(form).some((k) => String(form[k]) !== String(s[k]));
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const rate = Number(form.monthlyRatePct) || 0;
  const ex = example(75000, 12, form.interestEnabled ? rate : 0); // EC$1,000 purchase: EC$750 over 12 months
  const turningOn = form.interestEnabled && !s.interestEnabled;

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await adminApi('/settings', { method: 'PUT', body: {
        monthlyPlansEnabled: form.monthlyPlansEnabled,
        interestEnabled: form.interestEnabled,
        monthlyRatePct: Number(form.monthlyRatePct),
        merchantFeePct: Number(form.merchantFeePct),
        phoneCodes: form.phoneCodes,
        payBank: form.payBank,
        payInPerson: form.payInPerson,
        supportContact: form.supportContact,
      } });
      await load();
      setToast('Settings saved');
      setTimeout(() => setToast(''), 2500);
    } catch (err) { setError(err.message); }
    setBusy(false);
  };

  return (
    <>
      <h1 className="admin-title">Settings</h1>
      <p className="muted admin-sub">How Tamarind makes money. Changes apply to new plans and purchases only: plans already signed keep the terms in their agreement.</p>

      <div className="admin-grid settings-earned stagger">
        <div className="kpi"><span className="kpi-label">Store fees earned</span><span className="kpi-value">{money(data.earned.merchant_fees)}</span><span className="kpi-note">From every purchase</span></div>
        <div className="kpi"><span className="kpi-label">Interest earned</span><span className="kpi-value">{money(data.earned.interest)}</span><span className="kpi-note">{data.plans.with_interest} of {data.plans.monthly} monthly plan{data.plans.monthly === 1 ? '' : 's'} with interest</span></div>
      </div>

      <form className="settings" onSubmit={save}>
        <section className="setting-card">
          <label className="setting-row">
            <span><b>Monthly plans</b><small>Let customers switch purchases of EC$500 or more to 3, 6, 12, 18 or 24 monthly payments.</small></span>
            <input type="checkbox" className="switch" checked={form.monthlyPlansEnabled} onChange={set('monthlyPlansEnabled')} aria-label="Monthly plans" />
          </label>
        </section>

        <section className={'setting-card' + (form.monthlyPlansEnabled ? '' : ' off')}>
          <label className="setting-row">
            <span><b>Charge interest on monthly plans</b>
              <small>{form.interestEnabled ? 'New monthly plans include interest. Customers see it before they sign.' : 'Monthly plans are interest-free right now.'}</small></span>
            <input type="checkbox" className="switch" checked={form.interestEnabled} disabled={!form.monthlyPlansEnabled}
              onChange={set('interestEnabled')} aria-label="Charge interest on monthly plans" />
          </label>
          {form.interestEnabled && (
            <div className="setting-detail">
              <label className="setting-input">
                <span>Interest per month</span>
                <span className="pct-input">
                  <input type="number" inputMode="decimal" step="0.05" min={data.limits.monthlyRatePct[0]} max={data.limits.monthlyRatePct[1]}
                    value={form.monthlyRatePct} onChange={set('monthlyRatePct')} aria-label="Interest per month in percent" />
                  <em>%</em>
                </span>
              </label>
              <p className="muted small">Charged on the amount being paid over time, for each month of the plan. It doesn't compound.</p>
            </div>
          )}
          <div className="setting-example">
            <Icon name="tag" size={18} />
            <span>On a <b>EC$1,000</b> purchase over 12 months, the customer pays <b>{money(ex.each)}/month</b>
              {ex.interest > 0 ? <> with <b>{money(ex.interest)}</b> interest (about {ex.apr}% a year).</> : ' with no interest.'}</span>
          </div>
          {turningOn && (
            <p className="setting-warn"><Icon name="lock" size={16} /> Before you charge interest, check with your attorney that this rate is allowed and what licence you need.</p>
          )}
        </section>

        <section className="setting-card">
          <div className="setting-detail flush">
            <label className="setting-input">
              <span><b>Store fee</b><small>What stores pay you on each purchase. It's taken off what you pay the store.</small></span>
              <span className="pct-input">
                <input type="number" inputMode="decimal" step="0.25" min={data.limits.merchantFeePct[0]} max={data.limits.merchantFeePct[1]}
                  value={form.merchantFeePct} onChange={set('merchantFeePct')} aria-label="Store fee in percent" />
                <em>%</em>
              </span>
            </label>
            <p className="muted small">On a EC$1,000 purchase you keep {money(Math.round(100000 * (Number(form.merchantFeePct) || 0) / 100))}.</p>
          </div>
        </section>

        <section className="setting-card">
          <div className="setting-detail flush">
            <span className="setting-title"><b>How customers pay and reach you</b>
              <small>Shown in the app when a customer taps Pay. They then tell you they've paid, and you confirm it in Collections once the money is in.</small></span>
            <label className="field"><span className="field-label">Bank transfer details</span>
              <textarea className="input" rows={3} maxLength={400} value={form.payBank} onChange={set('payBank')}
                placeholder={'e.g. Republic Bank Grenada\nAccount name: Tamarind Ltd\nAccount number: 0000000'} /></label>
            <label className="field"><span className="field-label">Pay in person (optional)</span>
              <textarea className="input" rows={2} maxLength={400} value={form.payInPerson} onChange={set('payInPerson')}
                placeholder="e.g. Our office, Lagoon Road, St. George's. Mon-Fri 9am-4pm" /></label>
            <label className="field"><span className="field-label">Customer support phone or WhatsApp</span>
              <input className="input" maxLength={80} value={form.supportContact} onChange={set('supportContact')} placeholder="e.g. 473 555 0100 (call or WhatsApp)" />
              <span className="field-hint">Shown when a customer forgets their passcode.</span></label>
            {!form.payBank.trim() && !form.payInPerson.trim() && <p className="setting-warn"><Icon name="lock" size={16} /> Customers can't pay until you add at least one way to pay.</p>}
          </div>
        </section>

        <section className="setting-card">
          <label className="setting-row">
            <span><b>Text a code at sign-up</b>
              <small>{form.phoneCodes
                ? 'New customers must enter a code texted to their phone. Make sure texts work first (Texts and email, below).'
                : "Off: people sign up without a code. Call the number before you approve someone, to check it's really theirs."}</small></span>
            <input type="checkbox" className="switch" checked={!!form.phoneCodes} onChange={set('phoneCodes')} aria-label="Text a code at sign-up" />
          </label>
        </section>

        <p className="muted small"><Icon name="check" size={14} /> Pay in 4 is always interest-free, as the cardholder agreement promises.</p>
        {error && <p className="error">{error}</p>}
        <div className="settings-save">
          <button className="btn-primary" disabled={!dirty || busy}>{busy ? <Spinner /> : 'Save changes'}</button>
          {dirty && <button type="button" className="btn-pill ghost" onClick={() => setForm(s)}>Undo</button>}
        </div>
      </form>

      <Messaging />
      <Toast msg={toast} />
    </>
  );
}

const SMS_NAMES = { android: 'Your Android phone (SMS Gateway app)', twilio: 'Twilio' };

// Which text/email service the server is set up with (from .env), and a test message.
function Messaging() {
  const [n, setN] = useState(null);
  const [to, setTo] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  useEffect(() => { adminApi('/notify').then(setN).catch(() => setN({ sms: null, email: false })); }, []);
  if (!n) return null;
  const isEmail = to.includes('@');

  const test = async (e) => {
    e.preventDefault();
    setBusy(true);
    setResult(null);
    try {
      const r = await adminApi('/notify/test', { method: 'POST', body: isEmail ? { email: to } : { phone: to } });
      setResult(r.provider === 'log'
        ? { ok: false, msg: `Not really sent: no ${isEmail ? 'email' : 'text'} service is set up, so it was only written to the server log.` }
        : { ok: true, msg: `Sent. Check ${isEmail ? 'the inbox' : 'the phone'}.` });
    } catch (err) { setResult({ ok: false, msg: err.message }); }
    setBusy(false);
  };

  return (
    <div className="messaging">
      <h2 className="h2 settings-h2">Texts and email</h2>
      <section className="setting-card">
        <div className="setting-row static">
          <span><b>Text messages</b><small>{n.sms ? `Sent with ${SMS_NAMES[n.sms] || n.sms}. Sign-up codes and payment reminders go out by text.`
            : 'Not set up. Sign-up codes and payment reminders can\'t be texted yet. Set SMS_PROVIDER in the server\'s .env file.'}</small></span>
          <span className={'chip ' + (n.sms ? 'chip-green' : 'chip-red')}>{n.sms ? 'On' : 'Off'}</span>
        </div>
        <div className="setting-row static">
          <span><b>Email</b><small>{n.email ? 'Customers can get their sign-up code by email instead of a text.'
            : 'Not set up. Set the SMTP settings in the server\'s .env file to let customers get codes by email.'}</small></span>
          <span className={'chip ' + (n.email ? 'chip-green' : 'chip-violet')}>{n.email ? 'On' : 'Off'}</span>
        </div>
        <form className="setting-detail flush test-send" onSubmit={test}>
          <label className="field"><span className="field-label">Send a test to a phone number or email</span>
            <span className="pw-line">
              <input className="input" value={to} onChange={(e) => setTo(e.target.value)} placeholder="473 555 1234 or you@example.com" aria-label="Phone or email" />
              <button className="btn-pill" disabled={busy || to.trim().length < 5}>{busy ? <Spinner /> : 'Send test'}</button>
            </span>
          </label>
          {result && <p className={result.ok ? 'ok-text small' : 'error'}>{result.msg}</p>}
        </form>
      </section>
    </div>
  );
}
