import { useEffect, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { money } from '../api.js';
import { Avatar, Icon, Skeleton, Toast } from '../ui.jsx';
import { adminApi, statusChip } from './adminApi.js';
import { useLive } from '../live.js';

const FILTERS = [['', 'All'], ['pending', 'Pending'], ['approved', 'Approved'], ['frozen', 'Frozen'], ['id_needed', 'ID needed'], ['closed', 'Declined'], ['blocked', 'Blocked']];

export default function Customers() {
  const [params, setParams] = useSearchParams();
  const status = params.get('status') || '';
  const [search, setSearch] = useState('');
  const [list, setList] = useState(null);
  const [tick, setTick] = useState(0);
  const location = useLocation();
  const [toast, setToast] = useState(location.state?.toast || ''); // e.g. "X was deleted"
  useEffect(() => {
    if (!toast) return undefined;
    window.history.replaceState({}, ''); // don't show it again on refresh
    const t = setTimeout(() => setToast(''), 3000);
    return () => clearTimeout(t);
  }, [toast]);
  useLive(() => setTick((t) => t + 1)); // live updates: refetch with the current filter

  useEffect(() => {
    const t = setTimeout(() => {
      adminApi(`/customers?status=${status}&q=${encodeURIComponent(search)}`).then(setList).catch(() => setList([]));
    }, search ? 250 : 0); // wait until typing pauses
    return () => clearTimeout(t);
  }, [status, search, tick]);

  return (
    <>
      <h1 className="admin-title">Customers</h1>

      <div className="admin-toolbar">
        <div className="pill-row">
          {FILTERS.map(([k, label]) => (
            <button key={k} className={'pill' + (status === k ? ' on' : '')}
              onClick={() => setParams(k ? { status: k } : {})}>{label}</button>
          ))}
        </div>
        <div className="search admin-search">
          <Icon name="search" size={18} />
          <input placeholder="Search name or phone" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
      </div>

      <div className="table" role="table">
        <div className="tr th" role="row">
          <span>Customer</span><span>Status</span><span>Limit</span><span>Owes</span><span>Overdue</span><span />
        </div>
        {list === null && <Skeleton h={200} />}
        {list?.length === 0 && <p className="muted center pad">No customers found.</p>}
        <div className="stagger" key={status}>
          {list?.map((c) => (
            <Link key={c.id} to={`/admin/customers/${c.id}`} className="tr" role="row">
              <span className="td-main">
                <Avatar name={c.full_name} size={34} />
                <span><b>{c.full_name}</b><small>+1 {c.phone}{c.employer ? ` · ${c.employer}` : ''}</small></span>
              </span>
              <span data-label="Status">{c.id_needed
                ? <span className="chip chip-violet">ID needed</span>
                : <span className={'chip ' + statusChip(c.status)}>{c.status === 'closed' ? 'declined' : c.status}</span>}</span>
              <span data-label="Limit">{c.status === 'pending' ? '—' : money(c.credit_limit_cents, { whole: true })}</span>
              <span data-label="Owes">{money(c.owed)}</span>
              <span data-label="Overdue" className={c.overdue ? 'red' : 'muted'}>{c.overdue ? money(c.overdue) : '—'}</span>
              <span className="td-go"><Icon name="chevron" size={18} /></span>
            </Link>
          ))}
        </div>
      </div>
      <Toast msg={toast} />
    </>
  );
}
