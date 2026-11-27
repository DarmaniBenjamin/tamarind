import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { money, shortDate } from '../api.js';
import { Avatar, Icon, Sheet, Skeleton, Spinner, Toast } from '../ui.jsx';
import { adminApi, dateTime } from './adminApi.js';
import { useLive } from '../live.js';

const METHOD = { bank_transfer: 'Bank transfer', in_person: 'Paid in person', other: 'Other' };

export default function Collections() {
  const [list, setList] = useState(null);
  const [reports, setReports] = useState(null);
  const [busy, setBusy] = useState(0);
  const [rejecting, setRejecting] = useState(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const load = () => {
    adminApi('/collections').then(setList).catch(() => setList([]));
    adminApi('/payment-reports').then(setReports).catch(() => setReports([]));
  };
  const flash = (msg) => { setToast(msg); setTimeout(() => setToast(''), 2800); };
  const confirm = async (r) => {
    setBusy(r.id);
    try {
      await adminApi(`/payment-reports/${r.id}/confirm`, { method: 'POST' });
      flash(`${money(r.amount_cents)} from ${r.full_name} confirmed`);
      load();
    } catch (e) { flash(e.message); }
    setBusy(0);
  };
  const reject = async (e) => {
    e.preventDefault();
    setBusy(rejecting.id);
    setError('');
    try {
      await adminApi(`/payment-reports/${rejecting.id}/reject`, { method: 'POST', body: { note } });
      flash('The customer has been told');
      setRejecting(null);
      load();
    } catch (err) { setError(err.message); }
    setBusy(0);
  };
  const pending = (reports || []).filter((r) => r.status === 'pending');
  const recent = (reports || []).filter((r) => r.status !== 'pending').slice(0, 8);
  useEffect(() => { load(); }, []);
  useLive(load); // live updates

  const total = (list || []).reduce((s, i) => s + i.amount_cents, 0);

  return (
    <>
      <h1 className="admin-title">Collections</h1>

      {pending.length > 0 && (
        <>
          <h2 className="h2 first-h2">Payments to confirm</h2>
          <p className="muted admin-sub small">Customers say they paid. Check your bank or cash book for the reference, then confirm. Confirming marks the payment paid.</p>
          <div className="list-card reports">
            {pending.map((r) => (
              <div key={r.id} className="row report-row">
                <Avatar name={r.full_name} size={34} />
                <div className="row-main">
                  <b>{r.full_name} · {money(r.amount_cents)}</b>
                  <small>{METHOD[r.method]}{r.reference ? ` · their ref "${r.reference}"` : ''} · look for <b className="mono">{r.pay_reference}</b> · {r.merchant} · told us {dateTime(r.created_at)}</small>
                </div>
                <div className="agreement-actions">
                  <button className="btn-pill small" disabled={busy === r.id} onClick={() => confirm(r)}>{busy === r.id ? <Spinner /> : 'Money is in'}</button>
                  <button className="btn-pill small ghost" disabled={busy === r.id} onClick={() => { setNote(''); setError(''); setRejecting(r); }}>Not found</button>
                </div>
              </div>
            ))}
          </div>
          <h2 className="h2">Overdue</h2>
        </>
      )}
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

      {recent.length > 0 && (
        <>
          <h2 className="h2">Recently checked</h2>
          <div className="list-card">
            {recent.map((r) => (
              <div key={r.id} className="row">
                <span className={'chip ' + (r.status === 'confirmed' ? 'chip-green' : 'chip-red')}>{r.status === 'confirmed' ? 'Confirmed' : 'Not found'}</span>
                <div className="row-main"><b>{r.full_name} · {money(r.amount_cents)}</b>
                  <small>{METHOD[r.method]} · {dateTime(r.reviewed_at)}{r.reviewer ? ` · ${r.reviewer}` : ''}{r.note ? ` · "${r.note}"` : ''}</small></div>
              </div>
            ))}
          </div>
        </>
      )}

      <Sheet open={!!rejecting} onClose={() => setRejecting(null)} title="Payment not found">
        {rejecting && (
          <form className="partner-form" onSubmit={reject}>
            <p className="muted">{rejecting.full_name} said they paid {money(rejecting.amount_cents)}. Tell them what's wrong. They'll see this in the app and can try again.</p>
            <label className="field"><span className="field-label">Message to the customer</span>
              <input className="input" autoFocus value={note} maxLength={200} onChange={(e) => setNote(e.target.value)}
                placeholder={`No transfer with reference ${rejecting.pay_reference} has arrived yet`} /></label>
            {error && <p className="error">{error}</p>}
            <button className="btn-primary" disabled={busy === rejecting.id || note.trim().length < 3}>{busy === rejecting.id ? <Spinner /> : 'Send'}</button>
          </form>
        )}
      </Sheet>
      <Toast msg={toast} />
    </>
  );
}
