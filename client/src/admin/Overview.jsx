import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { money } from '../api.js';
import { CountUp, Icon, Skeleton } from '../ui.jsx';
import { actionLabel, adminApi, dateTime } from './adminApi.js';
import { useLive } from '../live.js';

export default function Overview() {
  const [d, setD] = useState(null);
  const load = () => adminApi('/overview').then(setD).catch(() => {});
  useEffect(() => { load(); }, []);
  useLive(load); // live updates

  if (!d) return <div className="admin-grid">{[1, 2, 3, 4].map((i) => <Skeleton key={i} h={110} />)}</div>;

  const tiles = [
    { label: 'Owed to you', value: d.outstanding, note: 'Payments not yet made' },
    { label: 'Overdue', value: d.overdue, note: `${d.overdueCount} missed payment${d.overdueCount === 1 ? '' : 's'}`, danger: d.overdue > 0, to: '/admin/collections' },
    { label: 'Collected this month', value: d.collectedThisMonth, note: 'Customer payments received' },
    { label: 'Merchant fees earned', value: d.fees, note: `${d.plans} purchase${d.plans === 1 ? '' : 's'} · ${money(d.lent, { whole: true })} lent` },
  ];

  return (
    <>
      <h1 className="admin-title">Overview</h1>

      <div className="admin-grid stagger">
        {tiles.map((t) => {
          const body = (
            <>
              <span className="kpi-label">{t.label}</span>
              <b className={'kpi-value' + (t.danger ? ' red' : '')}><CountUp cents={t.value} /></b>
              <span className="kpi-note">{t.note}</span>
            </>
          );
          return t.to
            ? <Link key={t.label} to={t.to} className="kpi">{body}</Link>
            : <div key={t.label} className="kpi">{body}</div>;
        })}
      </div>

      <div className="admin-cols">
        <section>
          <h2 className="h2">Customers</h2>
          <div className="list-card">
            {d.paymentsToCheck > 0 && (
              <Link to="/admin/collections" className="row">
                <span className="row-icon"><Icon name="wallet" /></span>
                <div className="row-main"><b>Payments to confirm</b><small>Customers say they paid. Check the money arrived</small></div>
                <b className="violet">{d.paymentsToCheck}</b>
                <Icon name="chevron" size={18} />
              </Link>
            )}
            {(d.employerPaymentsToCheck || []).map((e) => (
              <Link key={e.id} to={`/admin/employers/${e.id}`} className="row">
                <span className="row-icon"><Icon name="briefcase" /></span>
                <div className="row-main"><b>{e.name} sent {money(e.amount_cents)}</b><small>Salary deductions. Check the money arrived</small></div>
                <b className="violet">{e.n}</b>
                <Icon name="chevron" size={18} />
              </Link>
            ))}
            <Link to="/admin/customers?status=pending" className="row">
              <span className="row-icon"><Icon name="clock" /></span>
              <div className="row-main"><b>Waiting for approval</b><small>New applications to review</small></div>
              <b className={d.customers.pending ? 'violet' : ''}>{d.customers.pending}</b>
              <Icon name="chevron" size={18} />
            </Link>
            {d.customers.id_needed > 0 && (
              <Link to="/admin/customers?status=id_needed" className="row">
                <span className="row-icon"><Icon name="eye" /></span>
                <div className="row-main"><b>ID not verified</b><small>Approved before ID checks. Card locked until verified</small></div>
                <b className="violet">{d.customers.id_needed}</b>
                <Icon name="chevron" size={18} />
              </Link>
            )}
            <Link to="/admin/customers?status=approved" className="row">
              <span className="row-icon"><Icon name="check" /></span>
              <div className="row-main"><b>Approved</b><small>Can use their card</small></div>
              <b>{d.customers.approved}</b>
              <Icon name="chevron" size={18} />
            </Link>
            <Link to="/admin/customers?status=frozen" className="row">
              <span className="row-icon"><Icon name="lock" /></span>
              <div className="row-main"><b>Frozen</b><small>Paused by staff</small></div>
              <b>{d.customers.frozen}</b>
              <Icon name="chevron" size={18} />
            </Link>
            {d.customers.blocked > 0 && (
              <Link to="/admin/customers?status=blocked" className="row">
                <span className="row-icon"><Icon name="x" /></span>
                <div className="row-main"><b>Blocked</b><small>Access revoked. Records kept</small></div>
                <b>{d.customers.blocked}</b>
                <Icon name="chevron" size={18} />
              </Link>
            )}
          </div>
        </section>

        <section>
          <h2 className="h2">Recent activity</h2>
          <div className="list-card stagger">
            {!d.activity.length && <p className="muted center">Nothing yet.</p>}
            {d.activity.map((a) => (
              <div key={a.id} className="row">
                <div className="row-main">
                  <b>{actionLabel(a.action)}</b>
                  <small>
                    {a.customer ? `${a.customer} · ` : ''}
                    {a.details?.merchant ? `${a.details.merchant} · ` : ''}
                    {a.details?.amountCents ? `${money(a.details.amountCents)} · ` : ''}
                    {dateTime(a.created_at)}
                  </small>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </>
  );
}
