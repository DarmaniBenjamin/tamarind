import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { money, shortDate } from '../api.js';
import { Avatar, Icon, Skeleton } from '../ui.jsx';
import { adminApi } from './adminApi.js';
import { useLive } from '../live.js';

export default function Collections() {
  const [list, setList] = useState(null);
  const load = () => adminApi('/collections').then(setList).catch(() => setList([]));
  useEffect(() => { load(); }, []);
  useLive(load); // live updates

  const total = (list || []).reduce((s, i) => s + i.amount_cents, 0);

  return (
    <>
      <h1 className="admin-title">Collections</h1>
      <p className="muted admin-sub">
        {list === null ? 'Loading…' : list.length
          ? <>{list.length} overdue payment{list.length === 1 ? '' : 's'} · <b className="red">{money(total)}</b> to collect. Oldest first.</>
          : 'Nobody is behind on payments.'}
      </p>

      <div className="table" role="table">
        <div className="tr th cols-collect" role="row">
          <span>Customer</span><span>Amount</span><span>Days late</span><span>Last note</span><span />
        </div>
        {list === null && <Skeleton h={160} />}
        {list?.length === 0 && (
          <div className="empty"><span className="row-icon"><Icon name="check" /></span><b>All caught up</b></div>
        )}
        <div className="stagger">
          {list?.map((i) => (
            <Link key={i.id} to={`/admin/customers/${i.user_id}`} className="tr cols-collect" role="row">
              <span className="td-main">
                <Avatar name={i.full_name} size={34} />
                <span><b>{i.full_name}</b><small>{i.merchant} · was due {shortDate(i.due_date)}{i.salary_deduction ? ' · salary deduction' : ''}</small></span>
              </span>
              <span data-label="Amount"><b>{money(i.amount_cents)}</b></span>
              <span data-label="Days late"><span className={'chip ' + (i.days_late > 14 ? 'chip-red' : 'chip-violet')}>{i.days_late} day{i.days_late === 1 ? '' : 's'}</span></span>
              <span data-label="Last note" className="muted truncate">{i.last_note || '—'}</span>
              <span className="td-go"><Icon name="chevron" size={18} /></span>
            </Link>
          ))}
        </div>
      </div>
    </>
  );
}
