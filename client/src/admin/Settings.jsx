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

        <p className="muted small"><Icon name="check" size={14} /> Pay in 4 is always interest-free, as the cardholder agreement promises.</p>
        {error && <p className="error">{error}</p>}
        <div className="settings-save">
          <button className="btn-primary" disabled={!dirty || busy}>{busy ? <Spinner /> : 'Save changes'}</button>
          {dirty && <button type="button" className="btn-pill ghost" onClick={() => setForm(s)}>Undo</button>}
        </div>
      </form>
      <Toast msg={toast} />
    </>
  );
}
