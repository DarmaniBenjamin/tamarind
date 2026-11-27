// Partner stores: where customers can use their card, and what Tamarind owes each one.
import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { money } from '../api.js';
import { Icon, Sheet, Skeleton, Toast } from '../ui.jsx';
import { adminApi } from './adminApi.js';
import { useLive } from '../live.js';
import { StoreForm } from './PartnerForm.jsx';

export default function Stores() {
  const [list, setList] = useState(null);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const location = useLocation();
  const [toast, setToast] = useState(location.state?.toast || '');
  const nav = useNavigate();
  const load = () => adminApi('/stores').then(setList).catch(() => setList([]));
  useEffect(() => { load(); }, []);
  useLive(load);
  useEffect(() => {
    if (!toast) return undefined;
    window.history.replaceState({}, '');
    const t = setTimeout(() => setToast(''), 3000);
    return () => clearTimeout(t);
  }, [toast]);

  const add = async (f) => {
    setBusy(true);
    setError('');
    try {
      const s = await adminApi('/stores', { method: 'POST', body: f });
      nav(`/admin/stores/${s.id}`, { state: { toast: `${s.name} added. Now give the store a login.` } });
    } catch (e) { setError(e.message); }
    setBusy(false);
  };

  const owed = (list || []).reduce((s, m) => s + m.owed_cents, 0);
  const active = (list || []).filter((m) => m.active).length;

  return (
    <>
      <div className="admin-head">
        <div>
          <h1 className="admin-title">Stores</h1>
          <p className="muted admin-sub">
            {list === null ? 'Loading…' : list.length
              ? <>{active} active store{active === 1 ? '' : 's'}{owed > 0 ? <> · you owe stores <b>{money(owed)}</b></> : ''}</>
              : 'Add the stores where customers can use their Tamarind card.'}
          </p>
        </div>
        <button className="btn-pill head-btn" onClick={() => { setError(''); setAdding(true); }}><Icon name="plus" size={16} /> Add store</button>
      </div>

      <div className="table" role="table">
        <div className="tr th cols-stores" role="row">
          <span>Store</span><span>Sales</span><span>Fees earned</span><span>You owe</span><span>Logins</span><span />
        </div>
        {list === null && <Skeleton h={160} />}
        {list?.length === 0 && (
          <div className="empty"><span className="row-icon"><Icon name="store" /></span><span><b>No stores yet</b><br /><small className="muted">Customers can't buy anything until you add one.</small></span></div>
        )}
        <div className="stagger">
          {list?.map((m) => (
            <Link key={m.id} to={`/admin/stores/${m.id}`} className={'tr cols-stores' + (m.active ? '' : ' dim')} role="row">
              <span className="td-main">
                <span className="store-dot" style={{ background: m.color }}>{m.name[0]}</span>
                <span><b>{m.name}</b><small>{m.category}{m.active ? '' : ' · turned off'}</small></span>
              </span>
              <span data-label="Sales">{m.sales ? <>{money(m.sales_cents)}<small className="muted"> · {m.sales}</small></> : <span className="muted">—</span>}</span>
              <span data-label="Fees earned">{m.fees_cents ? money(m.fees_cents) : <span className="muted">—</span>}</span>
              <span data-label="You owe">{m.owed_cents > 0 ? <b>{money(m.owed_cents)}</b> : m.owed_cents < 0 ? <span className="muted">They owe {money(-m.owed_cents)}</span> : <span className="muted">—</span>}</span>
              <span data-label="Logins">{m.logins ? m.logins : <span className="chip chip-violet">None</span>}</span>
              <span className="td-go"><Icon name="chevron" size={18} /></span>
            </Link>
          ))}
        </div>
      </div>

      <Sheet open={adding} onClose={() => setAdding(false)} title="Add a store">
        {adding && <StoreForm onSave={add} busy={busy} error={error} />}
      </Sheet>
      <Toast msg={toast} />
    </>
  );
}
