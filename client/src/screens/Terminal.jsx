// DEMO: pretend to be a shop's card machine.
import { useEffect, useState } from 'react';
import { api, money, session, useDemo } from '../api.js';
import { Icon, Wordmark } from '../ui.jsx';

export default function Terminal() {
  const [stores, setStores] = useState([]);
  const [merchantId, setMerchantId] = useState('');
  const [amount, setAmount] = useState('');
  const [cardNumber, setCardNumber] = useState('');
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const demo = useDemo();

  useEffect(() => {
    api('/sim/merchants').then((l) => { setStores(l); setMerchantId(String(l[0]?.id || '')); }).catch(() => {});
    if (session.token) api('/card?reveal=1').then((c) => setCardNumber(c.number || '')).catch(() => {});
  }, []);

  const swipe = async (e) => {
    e.preventDefault();
    setBusy(true);
    setResult(null);
    try {
      setResult(await api('/sim/swipe', { method: 'POST', body: { cardNumber, merchantId, amount } }));
    } catch (err) {
      setResult({ approved: false, reason: err.message });
    }
    setBusy(false);
  };

  const store = stores.find((s) => String(s.id) === merchantId);

  if (demo === false) {
    return (
      <div className="terminal">
        <div className="term-head"><Wordmark size={20} /></div>
        <p className="muted center">The store terminal is only available on demo servers.</p>
      </div>
    );
  }

  return (
    <div className="terminal">
      <div className="term-head">
        <Wordmark size={20} />
        <span className="chip chip-violet">Store terminal · demo</span>
      </div>

      <form className="term-body" onSubmit={swipe}>
        <label>Store
          <select value={merchantId} onChange={(e) => setMerchantId(e.target.value)}>
            {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        <label>Amount (EC$)
          <input className="term-amount" inputMode="decimal" placeholder="0.00" value={amount}
            onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ''))} />
        </label>
        <label>Card number
          <input inputMode="numeric" placeholder="9999 …" value={cardNumber}
            onChange={(e) => setCardNumber(e.target.value.replace(/[^\d ]/g, ''))} />
        </label>
        <button className="btn-primary" disabled={busy || !amount || !cardNumber}>
          {busy ? 'Processing…' : `Charge ${amount ? money(Math.round(Number(amount) * 100)) : ''}`}
        </button>
      </form>

      {result && (
        <div className={'term-result ' + (result.approved ? 'ok' : 'bad')}>
          <span className="term-icon"><Icon name={result.approved ? 'check' : 'x'} size={34} stroke={2.6} /></span>
          <h2>{result.approved ? 'Approved' : 'Declined'}</h2>
          <p>{result.approved
            ? `${store?.name} is paid in full. The customer pays 25% now and the rest over 6 weeks.`
            : result.reason}</p>
        </div>
      )}
    </div>
  );
}
