import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { money, shortDate } from '../api.js';
import { Avatar, Icon, Sheet, Skeleton, Spinner, Toast } from '../ui.jsx';
import { adminApi, dateTime, statusChip } from './adminApi.js';

const ID_LABELS = { national_id: 'National ID', passport: 'Passport', drivers_licence: "Driver's licence" };

// Starting limit suggestion: 20% of monthly income, rounded to EC$50, between EC$200 and EC$1,500.
const suggestLimit = (incomeCents) => {
  if (!incomeCents) return 500;
  return Math.min(1500, Math.max(200, Math.round((incomeCents / 100) * 0.2 / 50) * 50));
};

const METHODS = [['cash', 'Cash at the office'], ['salary_deduction', 'Salary deduction'], ['bank_transfer', 'Bank transfer']];

export default function Customer() {
  const { id } = useParams();
  const [c, setC] = useState(null);
  const [error, setError] = useState('');
  const [limit, setLimit] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState('');
  const [toast, setToast] = useState('');
  const [paying, setPaying] = useState(null); // installment being recorded

  const load = () => adminApi(`/customers/${id}`).then((d) => {
    setC(d);
    setLimit(d.status === 'pending' ? String(suggestLimit(d.monthly_income_cents)) : String(d.credit_limit_cents / 100));
  }).catch((e) => setError(e.message));
  useEffect(() => { load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const flash = (m) => { setToast(m); setTimeout(() => setToast(''), 2500); };
  const run = async (key, fn, done) => {
    setBusy(key);
    try { await fn(); flash(done); await load(); } catch (e) { flash(e.message); }
    setBusy('');
  };

  if (error) return <p className="muted center pad">{error} · <Link className="link" to="/admin/customers">Back to customers</Link></p>;
  if (!c) return <Skeleton h={300} />;

  const pending = c.status === 'pending';
  const closed = c.status === 'closed';

  return (
    <>
      <Link to="/admin/customers" className="back-link"><Icon name="back" size={18} /> Customers</Link>

      <div className="admin-cols">
        <section>
          <div className="profile">
            <Avatar name={c.full_name} color="var(--violet)" size={64} />
            <div>
              <h2>{c.full_name}</h2>
              <p className="muted"><a href={`tel:+1${c.phone}`}>+1 {c.phone.replace(/(\d{3})(\d{3})(\d{4})/, '$1 $2 $3')}</a>{c.email ? ` · ${c.email}` : ''}</p>
              <span className={'chip ' + statusChip(c.status)}>{closed ? 'declined' : c.status}</span>
            </div>
          </div>

          {c.id_type && (
            <>
              <h2 className="h2 app-head">Application</h2>
              <div className="list-card app-details">
                <div className="row"><div className="row-main"><small>Age</small><b>{c.age} · born {shortDate(c.date_of_birth)}</b></div></div>
                <div className="row"><div className="row-main"><small>Parish</small><b>{c.parish}</b></div></div>
                <div className="row"><div className="row-main"><small>ID</small><b>{ID_LABELS[c.id_type] || c.id_type} {c.id_masked}</b></div></div>
                <div className="row"><div className="row-main"><small>Monthly income</small><b>{money(c.monthly_income_cents, { whole: true })}</b></div></div>
                <div className="row"><div className="row-main"><small>Agreed to terms</small><b>{c.agreed_terms_at ? dateTime(c.agreed_terms_at) : '—'}</b></div></div>
              </div>
              <h2 className="h2">Account</h2>
            </>
          )}
          <div className="list-card">
            <div className="row"><div className="row-main"><b>Employer</b><small>{c.employer || 'Not linked'}{c.employer && !c.partner_employer ? ' · not a partner' : ''}</small></div></div>
            <div className="row"><div className="row-main"><b>Salary deduction</b><small>Payments taken from pay on payday</small></div>
              <span className={'chip ' + (c.salary_deduction ? 'chip-green' : 'chip-violet')}>{c.salary_deduction ? 'On' : 'Off'}</span></div>
            <div className="row"><div className="row-main"><b>Owes</b><small>All unpaid instalments</small></div><b>{money(c.owed)}</b></div>
            <div className="row"><div className="row-main"><b>Card</b><small>{c.card ? `•••• ${c.card.last4}` : 'Issued when approved'}</small></div>
              {c.card && <span className={'chip ' + (c.card.status === 'active' ? 'chip-green' : 'chip-red')}>{c.card.status}</span>}</div>
            <div className="row"><div className="row-main"><b>Joined</b><small>{shortDate(c.created_at)}</small></div></div>
          </div>

          {!closed && (
            <>
              <h2 className="h2">{pending ? 'Review application' : 'Spending limit'}</h2>
              <form className="admin-form" onSubmit={(e) => {
                e.preventDefault();
                run('limit', () => pending
                  ? adminApi(`/customers/${id}/approve`, { method: 'POST', body: { limit } })
                  : adminApi(`/customers/${id}`, { method: 'PATCH', body: { limit } }),
                pending ? 'Approved and card issued' : 'Limit updated');
              }}>
                <div className="phone-input">
                  <span>EC$</span>
                  <input inputMode="decimal" value={limit} onChange={(e) => setLimit(e.target.value.replace(/[^\d.]/g, ''))} aria-label="Limit in EC$" />
                </div>
                <button className="btn-pill" disabled={busy === 'limit' || !limit}>
                  {busy === 'limit' ? <Spinner /> : pending ? 'Approve' : 'Save limit'}
                </button>
              </form>
              {pending && c.monthly_income_cents && (
                <p className="muted small suggest">Suggested {money(suggestLimit(c.monthly_income_cents) * 100, { whole: true })}: 20% of monthly income, capped at EC$1,500 to start.</p>
              )}
              <div className="admin-actions">
                {pending && (
                  <button className="btn-ghost" disabled={busy === 'decline'}
                    onClick={() => run('decline', () => adminApi(`/customers/${id}/decline`, { method: 'POST' }), 'Application declined')}>
                    Decline application
                  </button>
                )}
                {!pending && (
                  <button className="btn-ghost" disabled={busy === 'freeze'}
                    onClick={() => run('freeze', () => adminApi(`/customers/${id}`, {
                      method: 'PATCH', body: { status: c.status === 'frozen' ? 'approved' : 'frozen' },
                    }), c.status === 'frozen' ? 'Account unfrozen' : 'Account frozen')}>
                    {c.status === 'frozen' ? 'Unfreeze account' : 'Freeze account'}
                  </button>
                )}
              </div>
            </>
          )}
        </section>

        <section>
          <h2 className="h2 first-desktop">Plans</h2>
          <div className="list-card">
            {!c.plans.length && <p className="muted center">No purchases yet.</p>}
            {c.plans.map((p) => (
              <div key={p.id} className="plan-block">
                <div className="row">
                  <Avatar name={p.merchant} color={p.color} />
                  <div className="row-main"><b>{p.merchant}</b><small>{shortDate(p.created_at)} · {money(p.amount_cents)}</small></div>
                  <span className={'chip ' + (p.status === 'late' ? 'chip-red' : p.status === 'completed' ? 'chip-green' : 'chip-violet')}>{p.status}</span>
                </div>
                {p.installments.map((i) => (
                  <div key={i.id} className="inst-row">
                    <span>Payment {i.seq + 1}</span>
                    <span className={i.status === 'late' ? 'red' : 'muted'}>
                      {i.status === 'paid' ? `Paid ${shortDate(i.paid_at)}` : `${i.status === 'late' ? 'Overdue · ' : 'Due '}${shortDate(i.due_date)}`}
                    </span>
                    <b>{money(i.amount_cents)}</b>
                    {i.status !== 'paid'
                      ? <button className="btn-pill small" onClick={() => setPaying({ ...i, merchant: p.merchant })}>Record</button>
                      : <span className="inst-done"><Icon name="check" size={16} /></span>}
                  </div>
                ))}
              </div>
            ))}
          </div>

          <h2 className="h2">Notes</h2>
          <form className="admin-form" onSubmit={(e) => {
            e.preventDefault();
            run('note', () => adminApi(`/customers/${id}/notes`, { method: 'POST', body: { body: note } }).then(() => setNote('')), 'Note saved');
          }}>
            <div className="phone-input grow">
              <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Called, promised to pay Friday" aria-label="New note" />
            </div>
            <button className="btn-pill" disabled={busy === 'note' || !note.trim()}>{busy === 'note' ? <Spinner /> : 'Add'}</button>
          </form>
          <div className="list-card stagger">
            {!c.notes.length && <p className="muted center">No notes yet.</p>}
            {c.notes.map((n) => (
              <div key={n.id} className="row"><div className="row-main"><b className="note-body">{n.body}</b><small>{n.author || 'Staff'} · {dateTime(n.created_at)}</small></div></div>
            ))}
          </div>
        </section>
      </div>

      <Sheet open={!!paying} onClose={() => setPaying(null)} title="Record a payment">
        {paying && (
          <div className="pay-sheet">
            <p className="muted">{paying.merchant} · Payment {paying.seq + 1}</p>
            <p className="pay-amount">{money(paying.amount_cents)}</p>
            <p className="muted small">How did the customer pay?</p>
            <div className="list-card">
              {METHODS.map(([m, label]) => (
                <button key={m} className="row" disabled={!!busy} onClick={() => run('pay', () =>
                  adminApi(`/installments/${paying.id}/record-payment`, { method: 'POST', body: { method: m } }).then(() => setPaying(null)),
                'Payment recorded')}>
                  <div className="row-main"><b>{label}</b></div>
                  {busy === 'pay' ? <Spinner /> : <Icon name="chevron" size={18} />}
                </button>
              ))}
            </div>
          </div>
        )}
      </Sheet>
      <Toast msg={toast} />
    </>
  );
}
