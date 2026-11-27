// Store portal: store staff charge a customer's Tamarind card and see their sales and payouts.
// Logins are made by Tamarind in the admin portal (Stores > store > Add login).
import { useEffect, useRef, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { money, useDemo } from '../api.js';
import { Icon, Sheet, Skeleton, Spinner, Toast, Wordmark } from '../ui.jsx';
import { RefundForm } from '../admin/PartnerForm.jsx';
import { dateTime } from '../admin/adminApi.js';
import './store.css';

export const storeSession = {
  get token() { return localStorage.getItem('tm_store_token'); },
  set token(v) { v ? localStorage.setItem('tm_store_token', v) : localStorage.removeItem('tm_store_token'); },
};

async function storeApi(path, { method = 'GET', body } = {}) {
  const res = await fetch(`/api/store${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(storeSession.token ? { Authorization: `Bearer ${storeSession.token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== '/login') {
    storeSession.token = null;
    try { sessionStorage.setItem('tm_store_notice', data.error || ''); } catch { /* storage unavailable */ }
    window.location.href = '/store/login';
  }
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

export function StoreLogin() {
  const nav = useNavigate();
  const demo = useDemo();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(() => {
    try {
      const n = sessionStorage.getItem('tm_store_notice');
      sessionStorage.removeItem('tm_store_notice');
      return n && n !== 'Please log in again' ? n : '';
    } catch { return ''; }
  });
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const d = await storeApi('/login', { method: 'POST', body: { email, password } });
      storeSession.token = d.token;
      nav('/store', { replace: true });
    } catch (err) { setError(err.message); }
    setBusy(false);
  };

  return (
    <div className="login admin-login">
      <div className="login-brand"><Wordmark size={36} /><span className="admin-badge store-badge">Store</span></div>
      <form className="login-phone" onSubmit={submit}>
        <p className="muted center store-login-note">Log in to take Tamarind card payments.</p>
        <label htmlFor="email">Email</label>
        <div className="phone-input">
          <input id="email" type="email" autoComplete="username" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <label htmlFor="password">Password</label>
        <div className="phone-input">
          <input id="password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
        {error && <p className="error">{error}</p>}
        <button className="btn-primary" disabled={busy || !email || !password}>{busy ? <Spinner /> : 'Log in'}</button>
        <p className="muted small center">{demo ? 'Demo: store@tamarind.test · store1234' : 'No login? Ask Tamarind to set one up for your store.'}</p>
      </form>
    </div>
  );
}

const blankSale = { amount: '', cardNumber: '', expiry: '', cvv: '' };
const groupCard = (v) => v.replace(/\D/g, '').slice(0, 16).replace(/(\d{4})(?=\d)/g, '$1 ');
const formatExpiry = (v) => {
  const d = v.replace(/\D/g, '').slice(0, 4);
  return d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d;
};

export default function StorePortal() {
  const nav = useNavigate();
  const [me, setMe] = useState(null);
  const [sum, setSum] = useState(null);
  const [sale, setSale] = useState(blankSale);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const amountRef = useRef(null);
  const [refunding, setRefunding] = useState(null); // sale being refunded (a return)
  const [refundBusy, setRefundBusy] = useState(false);
  const [refundError, setRefundError] = useState('');
  const [toast, setToast] = useState('');
  const refund = async (f) => {
    setRefundBusy(true);
    setRefundError('');
    try {
      await storeApi(`/sales/${refunding.id}/refund`, { method: 'POST', body: f });
      setRefunding(null);
      setToast('Refund recorded. Tamarind lowers the customer\'s payments.');
      setTimeout(() => setToast(''), 3500);
      loadSummary();
    } catch (err) { setRefundError(err.message); }
    setRefundBusy(false);
  };

  const loadSummary = () => storeApi('/summary').then(setSum).catch(() => {});
  useEffect(() => {
    if (!storeSession.token) return;
    storeApi('/me').then(setMe).catch(() => {});
    loadSummary();
  }, []);

  if (!storeSession.token) return <Navigate to="/store/login" replace />;
  const logout = () => { storeSession.token = null; nav('/store/login', { replace: true }); };
  const set = (k, f = (v) => v) => (e) => setSale({ ...sale, [k]: f(e.target.value) });
  const cents = Math.round(Number(sale.amount) * 100) || 0;
  const ready = cents >= 1000 && sale.cardNumber.replace(/\D/g, '').length === 16 && /^\d{2}\/\d{2}$/.test(sale.expiry) && /^\d{3}$/.test(sale.cvv);

  const charge = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const r = await storeApi('/charge', { method: 'POST', body: sale });
      setResult(r);
      if (r.approved) { setSale(blankSale); loadSummary(); }
    } catch (err) { setError(err.message); }
    setBusy(false);
  };
  const another = () => { setResult(null); setTimeout(() => amountRef.current?.focus(), 50); };

  return (
    <div className="admin store-portal">
      <header className="admin-top">
        <div className="admin-brand"><Wordmark size={22} /><span className="admin-badge store-badge">Store</span></div>
        <div className="store-name">{me ? <><span className="store-dot" style={{ background: me.color }}>{me.store[0]}</span><b>{me.store}</b></> : null}</div>
        <div className="admin-user">
          <span className="muted small admin-name" title={me?.name}>{me?.name}</span>
          <button className="admin-logout" onClick={logout}>Log out</button>
        </div>
      </header>

      <main className="admin-main">
        <div className="admin-cols store-cols">
          <section>
            <h1 className="admin-title">New sale</h1>
            {result?.approved ? (
              <div className="store-result ok">
                <span className="term-icon"><Icon name="check" size={34} stroke={2.6} /></span>
                <h2>Approved</h2>
                <p className="store-collect">Collect <b>{money(result.downCents)}</b> from {result.customer} now</p>
                <p className="muted">That's the first of 4 payments. Tamarind pays you the rest of the {money(result.amountCents)} sale, minus the fee, and collects the other 3 payments from the customer.</p>
                <button className="btn-primary" onClick={another} autoFocus>New sale</button>
              </div>
            ) : (
              <form className="store-sale partner-form" onSubmit={charge}>
                <label className="field"><span className="field-label">Amount (EC$)</span>
                  <input ref={amountRef} className="input store-amount" inputMode="decimal" placeholder="0.00" autoFocus value={sale.amount}
                    onChange={set('amount', (v) => v.replace(/[^\d.]/g, ''))} />
                </label>
                <label className="field"><span className="field-label">Card number</span>
                  <input className="input mono" inputMode="numeric" autoComplete="off" placeholder="9999 0000 0000 0000" value={sale.cardNumber}
                    onChange={set('cardNumber', groupCard)} />
                  <span className="field-hint">The customer opens the Card tab in the Tamarind app and shows you their card.</span>
                </label>
                <div className="field-row">
                  <label className="field"><span className="field-label">Expiry</span>
                    <input className="input mono" inputMode="numeric" autoComplete="off" placeholder="MM/YY" value={sale.expiry} onChange={set('expiry', formatExpiry)} /></label>
                  <label className="field"><span className="field-label">Security code</span>
                    <input className="input mono" inputMode="numeric" autoComplete="off" placeholder="CVV" value={sale.cvv}
                      onChange={set('cvv', (v) => v.replace(/\D/g, '').slice(0, 3))} /></label>
                </div>
                {result && !result.approved && (
                  <div className="store-result bad"><Icon name="x" size={20} stroke={2.6} /><span><b>Declined.</b> {result.reason}</span></div>
                )}
                {error && <p className="error">{error}</p>}
                <button className="btn-primary" disabled={busy || !ready}>
                  {busy ? <Spinner /> : cents ? `Charge ${money(cents)}` : 'Charge'}</button>
                {cents > 0 && cents < 1000 && <p className="muted small center">The smallest purchase is EC$10.</p>}
                {cents >= 1000 && <p className="muted small center">The customer pays {money(Math.round(cents * 0.25))} to you now, then 3 payments to Tamarind.</p>}
              </form>
            )}
          </section>

          <section>
            <h2 className="h2 first-desktop">Your sales</h2>
            {!sum ? <Skeleton h={120} /> : (
              <>
                <div className="admin-grid three">
                  <div className="kpi"><span className="kpi-label">Today</span><span className="kpi-value">{money(sum.today_cents)}</span><span className="kpi-note">{sum.today_count} sale{sum.today_count === 1 ? '' : 's'}</span></div>
                  <div className="kpi"><span className="kpi-label">This month</span><span className="kpi-value">{money(sum.month_cents)}</span><span className="kpi-note">All sales</span></div>
                  {sum.owed_cents >= 0
                    ? <div className="kpi"><span className="kpi-label">Tamarind owes you</span><span className="kpi-value">{money(sum.owed_cents)}</span><span className="kpi-note">Not paid yet</span></div>
                    : <div className="kpi"><span className="kpi-label">You owe Tamarind</span><span className="kpi-value">{money(-sum.owed_cents)}</span><span className="kpi-note">From refunds. Taken off your next payment</span></div>}
                </div>
                <h2 className="h2">Recent sales</h2>
                <div className="list-card">
                  {sum.sales.length === 0 && <p className="muted">No sales yet.</p>}
                  {sum.sales.map((s) => (
                    <div key={s.id} className="row">
                      <div className="row-main"><b>{money(s.amount_cents)} · {s.customer}</b>
                        <small>{dateTime(s.created_at)}{s.cashier ? ` · ${s.cashier}` : ''} · you took {money(s.down_payment_cents)} · fee {money(s.merchant_fee_cents)}{s.refunded_cents ? ` · ${money(s.refunded_cents)} refunded` : ''}</small></div>
                      {s.refunded_cents < s.amount_cents && (
                        <button className="btn-pill small ghost" onClick={() => { setRefundError(''); setRefunding(s); }}>Refund</button>
                      )}
                    </div>
                  ))}
                </div>
                <h2 className="h2">Payments from Tamarind</h2>
                <div className="list-card">
                  {sum.payouts.length === 0 && <p className="muted">None yet.</p>}
                  {sum.payouts.map((p) => (
                    <div key={p.id} className="row">
                      <span className="row-icon"><Icon name="wallet" /></span>
                      <div className="row-main"><b>{money(p.amount_cents)}</b><small>{dateTime(p.created_at)}{p.reference ? ` · ${p.reference}` : ''}</small></div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </section>
        </div>
      </main>
      <Sheet open={!!refunding} onClose={() => setRefunding(null)} title="Refund a sale">
        {refunding && <RefundForm sale={`${money(refunding.amount_cents)} sale to ${refunding.customer}`} maxCents={refunding.amount_cents - refunding.refunded_cents}
          busy={refundBusy} error={refundError} onSubmit={refund}
          note="Don't give the customer cash back. Tamarind lowers their payments, and refunds anything they already paid. The refund, minus the fee, comes off what Tamarind pays you." />}
      </Sheet>
      <Toast msg={toast} />
    </div>
  );
}
