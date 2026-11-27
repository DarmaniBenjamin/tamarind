// One partner store: details, logins for the store portal, sales, and paying the store.
import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { money, shortDate } from '../api.js';
import { Icon, Sheet, Skeleton, Spinner, Toast } from '../ui.jsx';
import { adminApi, dateTime } from './adminApi.js';
import { useLive } from '../live.js';
import { StoreForm } from './PartnerForm.jsx';
import Logins from './Logins.jsx';

const METHODS = [['bank_transfer', 'Bank transfer'], ['cheque', 'Cheque'], ['cash', 'Cash']];
const methodLabel = (m) => METHODS.find(([k]) => k === m)?.[1] || m;

export default function Store() {
  const { id } = useParams();
  const nav = useNavigate();
  const location = useLocation();
  const [s, setS] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [toast, setToast] = useState(location.state?.toast || '');
  const [editing, setEditing] = useState(false);
  const [formError, setFormError] = useState('');
  const [payout, setPayout] = useState({ amount: '', method: 'bank_transfer', reference: '' });
  const [confirmDelete, setConfirmDelete] = useState(false);

  const load = () => adminApi(`/stores/${id}`).then(setS).catch((e) => setError(e.message));
  useEffect(() => { load(); }, [id]);
  useLive(load);
  useEffect(() => {
    if (!toast) return undefined;
    window.history.replaceState({}, '');
    const t = setTimeout(() => setToast(''), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  const run = async (key, fn, msg, reload = true) => {
    setBusy(key);
    setFormError('');
    try {
      await fn();
      if (reload) await load();
      if (msg) setToast(msg);
      return true;
    } catch (e) {
      setFormError(e.message);
      return false;
    } finally { setBusy(''); }
  };

  if (error) return <><Link to="/admin/stores" className="back-link"><Icon name="back" size={18} /> Stores</Link><p className="error">{error}</p></>;
  if (!s) return <><Link to="/admin/stores" className="back-link"><Icon name="back" size={18} /> Stores</Link><Skeleton h={300} /></>;

  const body = (extra = {}) => ({
    name: s.name, category: s.category, offer: s.offer, color: s.color, contactName: s.contact_name, phone: s.phone,
    email: s.email, payoutDetails: s.payout_details, active: s.active, ...extra,
  });
  const portal = `${window.location.origin}/store`;

  return (
    <>
      <Link to="/admin/stores" className="back-link"><Icon name="back" size={18} /> Stores</Link>

      <div className="admin-cols">
        <section>
          <div className="profile">
            <span className="store-dot big" style={{ background: s.color }}>{s.name[0]}</span>
            <div>
              <h2>{s.name}</h2>
              <p className="muted">{s.category} · {s.offer}</p>
              <span className={'chip ' + (s.active ? 'chip-green' : 'chip-red')}>{s.active ? 'Active' : 'Turned off'}</span>
            </div>
          </div>

          <div className="admin-grid three">
            <div className="kpi"><span className="kpi-label">Sales</span><span className="kpi-value">{money(s.sales_cents)}</span><span className="kpi-note">{s.sales} purchase{s.sales === 1 ? '' : 's'}</span></div>
            <div className="kpi"><span className="kpi-label">Fees earned</span><span className="kpi-value">{money(s.fees_cents)}</span><span className="kpi-note">Kept from sales</span></div>
            {s.owed_cents >= 0
              ? <div className="kpi"><span className="kpi-label">You owe</span><span className="kpi-value">{money(s.owed_cents)}</span><span className="kpi-note">Not paid out yet</span></div>
              : <div className="kpi"><span className="kpi-label">Store owes you</span><span className="kpi-value">{money(-s.owed_cents)}</span><span className="kpi-note">From refunds. Comes off the next payout</span></div>}
          </div>

          <h2 className="h2">Details</h2>
          <div className="list-card">
            <div className="row"><div className="row-main"><b>Contact</b><small>{[s.contact_name, s.phone, s.email].filter(Boolean).join(' · ') || 'Not added'}</small></div></div>
            <div className="row"><div className="row-main"><b>Pay the store to</b><small>{s.payout_details || 'Not added'}</small></div></div>
            <div className="row"><div className="row-main"><b>Added</b><small>{shortDate(s.created_at)}</small></div></div>
          </div>
          <div className="btn-line">
            <button className="btn-pill ghost" onClick={() => { setFormError(''); setEditing(true); }}>Edit details</button>
            <button className="btn-pill ghost" disabled={busy === 'active'}
              onClick={() => run('active', () => adminApi(`/stores/${id}`, { method: 'PUT', body: body({ active: !s.active }) }),
                s.active ? 'Store turned off. Its logins stop working and customers can no longer buy there.' : 'Store turned on')}>
              {busy === 'active' ? <Spinner /> : s.active ? 'Turn off store' : 'Turn store back on'}
            </button>
            {s.deletable && <button className="btn-pill ghost red-text" onClick={() => setConfirmDelete(true)}>Delete</button>}
          </div>

          <Logins logins={s.logins} basePath={`/stores/${id}`} portal={portal} who="store" title="Store logins"
            note="Staff log in to charge a customer's Tamarind card at" empty="No logins yet. Add one so the store can take payments."
            placeholder="e.g. Front till or the cashier's name" onChanged={load} onToast={setToast} />
        </section>

        <section>
          <h2 className="h2 first-desktop">Pay the store</h2>
          <div className="setting-card pay-store">
            <p className="muted small">Each purchase: the store takes the first payment (25%) at the till, and you pay the store the rest minus your fee. Record each payment you send here.</p>
            <form className="partner-form" onSubmit={(e) => {
              e.preventDefault();
              run('payout', () => adminApi(`/stores/${id}/payouts`, { method: 'POST', body: payout }), 'Payout recorded')
                .then((ok) => ok && setPayout({ amount: '', method: 'bank_transfer', reference: '' }));
            }}>
              <div className="field-row">
                <label className="field"><span className="field-label">Amount (EC$)</span>
                  <input className="input" inputMode="decimal" value={payout.amount} placeholder={(s.owed_cents / 100).toFixed(2)}
                    onChange={(e) => setPayout({ ...payout, amount: e.target.value.replace(/[^\d.]/g, '') })} />
                </label>
                <label className="field"><span className="field-label">Paid by</span>
                  <select className="input" value={payout.method} onChange={(e) => setPayout({ ...payout, method: e.target.value })}>
                    {METHODS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                  </select>
                </label>
              </div>
              <label className="field"><span className="field-label">Reference (optional)</span>
                <input className="input" value={payout.reference} maxLength={80} placeholder="e.g. transfer or cheque number"
                  onChange={(e) => setPayout({ ...payout, reference: e.target.value })} />
              </label>
              {formError && !editing && <p className="error">{formError}</p>}
              <div className="btn-line">
                <button className="btn-pill" disabled={busy === 'payout' || !Number(payout.amount)}>{busy === 'payout' ? <Spinner /> : 'Record payout'}</button>
                {s.owed_cents > 0 && <button type="button" className="btn-pill ghost" onClick={() => setPayout({ ...payout, amount: (s.owed_cents / 100).toFixed(2) })}>Pay all {money(s.owed_cents)}</button>}
              </div>
            </form>
          </div>

          <h2 className="h2">Payouts</h2>
          <div className="list-card">
            {s.payouts.length === 0 && <p className="muted">Nothing paid out yet.</p>}
            {s.payouts.map((p) => (
              <div key={p.id} className="row">
                <span className="row-icon"><Icon name="wallet" /></span>
                <div className="row-main"><b>{money(p.amount_cents)}</b><small>{methodLabel(p.method)}{p.reference ? ` · ${p.reference}` : ''} · {dateTime(p.created_at)}{p.admin ? ` · ${p.admin}` : ''}</small></div>
              </div>
            ))}
          </div>

          <h2 className="h2">Recent sales</h2>
          <div className="list-card">
            {s.recent_sales.length === 0 && <p className="muted">No sales yet.</p>}
            {s.recent_sales.map((p) => (
              <div key={p.id} className="row">
                <div className="row-main"><b>{money(p.amount_cents)} · {p.customer}</b>
                  <small>{dateTime(p.created_at)}{p.cashier ? ` · ${p.cashier}` : ''} · fee {money(p.merchant_fee_cents)} · store took {money(p.down_payment_cents)}{p.refunded_cents ? ` · ${money(p.refunded_cents)} refunded` : ''}</small></div>
              </div>
            ))}
          </div>
        </section>
      </div>

      <Sheet open={editing} onClose={() => setEditing(false)} title="Edit store">
        {editing && <StoreForm store={s} busy={busy === 'edit'} error={formError}
          onSave={(f) => run('edit', () => adminApi(`/stores/${id}`, { method: 'PUT', body: { ...f, active: s.active } }), 'Saved')
            .then((ok) => ok && setEditing(false))} />}
      </Sheet>

      <Sheet open={confirmDelete} onClose={() => setConfirmDelete(false)} title={`Delete ${s.name}?`}>
        {confirmDelete && (
          <div className="partner-form">
            <p className="muted">This store has no sales, so it can be deleted completely, along with its logins.</p>
            {formError && <p className="error">{formError}</p>}
            <button className="btn-danger wide" disabled={busy === 'delete'} onClick={() => run('delete', () => adminApi(`/stores/${id}`, { method: 'DELETE' }), '', false)
              .then((ok) => ok && nav('/admin/stores', { replace: true, state: { toast: `${s.name} deleted` } }))}>
              {busy === 'delete' ? <Spinner /> : 'Delete store'}</button>
          </div>
        )}
      </Sheet>
      <Toast msg={toast} />
    </>
  );
}
