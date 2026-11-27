// Paying a payment: how to pay Tamarind (bank transfer or in person), then "I've paid".
// Staff confirm it in the admin portal once the money arrives.
import { useEffect, useState } from 'react';
import { api, money, shortDate } from '../api.js';
import { Icon, Spinner } from '../ui.jsx';

function Copy({ text, label }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" className="copy-btn" onClick={() => {
      navigator.clipboard?.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); }).catch(() => {});
    }} aria-label={`Copy ${label}`}>{done ? <><Icon name="check" size={14} /> Copied</> : 'Copy'}</button>
  );
}

export default function PaySheet({ inst, onDone }) {
  const [info, setInfo] = useState(null);
  const [error, setError] = useState('');
  const [method, setMethod] = useState('');
  const [reference, setReference] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { api('/pay-info').then(setInfo).catch((e) => setError(e.message)); }, []);

  if (!info) return error ? <p className="error">{error}</p> : <div className="center pad"><Spinner /></div>;

  const methods = [
    info.bank && ['bank_transfer', 'Bank transfer'],
    info.inPerson && ['in_person', 'In person'],
    ['other', 'Other'],
  ].filter(Boolean);
  const pending = inst.report?.status === 'pending';
  const rejected = inst.report?.status === 'rejected';
  const nothing = !info.bank && !info.inPerson;

  const report = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api(`/installments/${inst.id}/report`, { method: 'POST', body: { method, reference } });
      onDone("Thanks! We'll confirm your payment once it arrives.");
    } catch (err) { setError(err.message); }
    setBusy(false);
  };
  const demoPay = async () => {
    setBusy(true);
    try {
      await api(`/installments/${inst.id}/pay`, { method: 'POST' });
      onDone(`Paid ${money(inst.amount)}`);
    } catch (err) { setError(err.message); }
    setBusy(false);
  };

  return (
    <div className="pay-flow">
      <div className="pay-head">
        <b className="pay-big">{money(inst.amount)}</b>
        <small className={inst.status === 'late' ? 'red' : 'muted'}>
          {inst.plan?.merchant}{inst.plan?.merchant ? ' · ' : ''}{inst.status === 'late' ? `overdue since ${shortDate(inst.dueDate)}` : `due ${shortDate(inst.dueDate)}`}
        </small>
      </div>

      {pending ? (
        <div className="pay-status"><Icon name="clock" size={18} /><span><b>We're checking your payment.</b> Once the money arrives we'll mark it paid. You don't need to do anything else.</span></div>
      ) : (
        <>
          {rejected && <div className="alert"><Icon name="x" size={18} /><span><b>We couldn't find your last payment:</b> {inst.report.note}</span></div>}
          {info.salaryDeduction && inst.status !== 'late' && (
            <p className="pay-note"><Icon name="check" size={16} /> This is taken from your salary on payday. Only pay here if you want to pay early.</p>
          )}

          {nothing ? (
            <p className="muted">Payment details aren't available yet. Please contact Tamarind to pay.</p>
          ) : (
            <>
              <div className="pay-ref">
                <div><small>Your payment reference</small><b className="mono">{info.reference}</b></div>
                <Copy text={info.reference} label="reference" />
              </div>
              <p className="muted small">Put this reference on your transfer or give it at the counter, so we know the payment is yours.</p>
              {info.bank && (
                <div className="pay-way">
                  <div className="pay-way-head"><b>Bank transfer</b><Copy text={info.bank} label="bank details" /></div>
                  <p>{info.bank}</p>
                </div>
              )}
              {info.inPerson && (
                <div className="pay-way">
                  <div className="pay-way-head"><b>Pay in person</b></div>
                  <p>{info.inPerson}</p>
                </div>
              )}

              <form className="pay-told" onSubmit={report}>
                <h3>Already paid? Tell us</h3>
                <div className="choice-grid" role="radiogroup" aria-label="How you paid" style={{ gridTemplateColumns: `repeat(${methods.length}, 1fr)` }}>
                  {methods.map(([k, label]) => (
                    <button type="button" key={k} role="radio" aria-checked={method === k}
                      className={'choice' + (method === k ? ' on' : '')} onClick={() => setMethod(k)}>
                      <span className="choice-dot" />{label}
                    </button>
                  ))}
                </div>
                <input className="input" value={reference} maxLength={80} onChange={(e) => setReference(e.target.value)}
                  placeholder="Transfer or receipt number (optional)" aria-label="Transfer or receipt number" />
                {error && <p className="error">{error}</p>}
                <button className="btn-primary" disabled={busy || !method}>{busy ? <Spinner /> : `I've paid ${money(inst.amount)}`}</button>
              </form>
            </>
          )}
        </>
      )}

      {info.demo && !pending && (
        <button type="button" className="link center-block demo-pay" disabled={busy} onClick={demoPay}>Demo: mark as paid now</button>
      )}
    </div>
  );
}
