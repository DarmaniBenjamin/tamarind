// Switch a Pay in 4 purchase to monthly payments: pick a length, see the full cost, sign.
import { useEffect, useState } from 'react';
import { api, money } from '../api.js';
import { Icon, Spinner } from '../ui.jsx';
import { SignDocument } from './SignDoc.jsx';

const longDate = (d) => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

export default function ExtendPlan({ plan, name, onDone, onCancel }) {
  const [data, setData] = useState(null);
  const [months, setMonths] = useState(null);
  const [doc, setDoc] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api(`/plans/${plan.id}/extend`).then((d) => {
      setData(d);
      if (d.eligible) setMonths(d.options[Math.min(1, d.options.length - 1)].months);
    }).catch((e) => setError(e.message));
  }, [plan.id]);

  const review = async () => {
    setError('');
    try { setDoc(await api(`/plans/${plan.id}/extend/${months}`)); } catch (e) { setError(e.message); }
  };

  const sign = async ({ signature, read }) => {
    setError('');
    try {
      await api(`/plans/${plan.id}/extend`, { method: 'POST', body: { months, sha256: doc.sha256, signature, read } });
      onDone(`Switched to ${months} monthly payments`);
    } catch (e) { setError(e.message); }
  };

  if (!data) return <div className="center pad">{error ? <p className="error">{error}</p> : <Spinner />}</div>;
  if (!data.eligible) {
    return (
      <div className="extend">
        <p className="muted">{data.reason}</p>
        <button className="btn-pill ghost" onClick={onCancel}>Back</button>
      </div>
    );
  }

  if (doc) {
    return (
      <div className="extend extend-sign">
        <button className="link back-link-inline" onClick={() => setDoc(null)}><Icon name="back" size={16} /> Change plan</button>
        <SignDocument doc={doc} expectedName={name} submitLabel={`Sign and switch to ${months} months`}
          error={error} onType={() => setError('')} onSign={sign} />
      </div>
    );
  }

  const o = data.options.find((x) => x.months === months);
  return (
    <div className="extend">
      <p className="muted small">Pay the {money(data.financedCents)} you still owe over more months. {data.options[0].ratePct > 0 ? 'Pay in 4 has no interest; monthly plans do.' : 'Monthly plans have no interest right now.'}</p>
      <div className="term-grid" role="radiogroup" aria-label="Plan length">
        {data.options.map((x) => (
          <button key={x.months} role="radio" aria-checked={x.months === months} className={'term' + (x.months === months ? ' on' : '')}
            onClick={() => setMonths(x.months)}>
            <b>{x.months} months</b>
            <span>{money(x.monthlyCents)}/mo</span>
          </button>
        ))}
      </div>
      {o && (
        <div className="term-detail" key={o.months}>
          <div className="term-big"><b>{money(o.monthlyCents)}</b><span>a month for {o.months} months</span></div>
          <dl>
            <dt>Interest</dt><dd>{o.interestCents > 0 ? <>{money(o.interestCents)} <small>({o.ratePct}% a month on {money(o.financedCents)})</small></> : 'None'}</dd>
            <dt>Total you'll repay</dt><dd>{money(o.totalCents)}</dd>
            {o.interestCents > 0 && <><dt>Yearly rate (APR)</dt><dd>about {o.aprPct}%</dd></>}
            <dt>First payment</dt><dd>{longDate(o.firstDue)}</dd>
            <dt>Last payment</dt><dd>{longDate(o.lastDue)}</dd>
          </dl>
          {o.lastCents !== o.monthlyCents && <p className="muted small">The last payment is {money(o.lastCents)} to even out the cents.</p>}
        </div>
      )}
      {error && <p className="error">{error}</p>}
      <button className="btn-primary" onClick={review}>Review agreement</button>
      <button className="btn-pill ghost center-self" onClick={onCancel}>Keep Pay in 4</button>
    </div>
  );
}
