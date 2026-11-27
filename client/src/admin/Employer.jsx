// One partner employer: details, and the salary deduction list to send them each payday.
import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { money, shortDate } from '../api.js';
import { Avatar, Icon, Sheet, Skeleton, Spinner, Toast } from '../ui.jsx';
import { adminApi, adminDownload, dateTime } from './adminApi.js';
import { useLive } from '../live.js';
import { EmployerForm } from './PartnerForm.jsx';
import { cycleLabel } from './Employers.jsx';
import Logins from './Logins.jsx';

const todayInGrenada = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Grenada' });

export default function Employer() {
  const { id } = useParams();
  const nav = useNavigate();
  const location = useLocation();
  const [e, setE] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [formError, setFormError] = useState('');
  const [toast, setToast] = useState(location.state?.toast || '');
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [through, setThrough] = useState(todayInGrenada());
  const [list, setList] = useState(null);
  const [skip, setSkip] = useState(new Set()); // customers the employer could not deduct from
  const [receiving, setReceiving] = useState(false);
  const [reference, setReference] = useState('');
  const [rejecting, setRejecting] = useState(null); // employer payment that wasn't found
  const [rejectNote, setRejectNote] = useState('');

  const loadEmployer = () => adminApi(`/employers/${id}`).then(setE).catch((err) => setError(err.message));
  const loadList = () => adminApi(`/employers/${id}/payroll?through=${through}`).then(setList).catch((err) => setFormError(err.message));
  useEffect(() => { loadEmployer(); }, [id]);
  useEffect(() => { if (/^\d{4}-\d{2}-\d{2}$/.test(through)) { setList(null); setSkip(new Set()); loadList(); } }, [id, through]);
  useLive(() => { loadEmployer(); loadList(); });
  useEffect(() => {
    if (!toast) return undefined;
    window.history.replaceState({}, '');
    const t = setTimeout(() => setToast(''), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  const run = async (key, fn, msg) => {
    setBusy(key);
    setFormError('');
    try {
      await fn();
      if (msg) setToast(msg);
      return true;
    } catch (err) {
      setFormError(err.message);
      return false;
    } finally { setBusy(''); }
  };

  const back = <Link to="/admin/employers" className="back-link"><Icon name="back" size={18} /> Employers</Link>;
  if (error) return <>{back}<p className="error">{error}</p></>;
  if (!e) return <>{back}<Skeleton h={300} /></>;

  const body = (extra = {}) => ({ name: e.name, payCycle: e.pay_cycle, contactName: e.contact_name, phone: e.phone, email: e.email, active: e.active, ...extra });
  const chosen = (list?.people || []).filter((p) => !skip.has(p.user_id));
  const chosenTotal = chosen.reduce((s, p) => s + p.total_cents, 0);
  const toggle = (uid) => { const n = new Set(skip); n.has(uid) ? n.delete(uid) : n.add(uid); setSkip(n); };

  return (
    <>
      {back}
      <div className="admin-cols">
        <section>
          <div className="profile">
            <span className="row-icon big"><Icon name="briefcase" size={28} /></span>
            <div>
              <h2>{e.name}</h2>
              <p className="muted">Staff paid {cycleLabel(e.pay_cycle).toLowerCase()}</p>
              <span className={'chip ' + (e.active ? 'chip-green' : 'chip-red')}>{e.active ? 'Active' : 'Turned off'}</span>
            </div>
          </div>
          <div className="admin-grid three">
            <div className="kpi"><span className="kpi-label">Customers</span><span className="kpi-value">{e.customers}</span><span className="kpi-note">Work here</span></div>
            <div className="kpi"><span className="kpi-label">Salary deduction</span><span className="kpi-value">{e.deduction_customers}</span><span className="kpi-note">Pay from salary</span></div>
            <div className="kpi"><span className="kpi-label">Due now</span><span className="kpi-value">{money(e.due_cents)}</span><span className="kpi-note">To deduct</span></div>
          </div>

          <h2 className="h2">Payroll contact</h2>
          <div className="list-card">
            <div className="row"><div className="row-main"><b>{e.contact_name || 'No contact added'}</b>
              <small>{[e.phone, e.email].filter(Boolean).join(' · ') || 'Add who you send the deduction list to'}</small></div>
              {e.email && <a className="btn-pill small ghost" href={`mailto:${e.email}`}>Email</a>}</div>
            <div className="row"><div className="row-main"><b>Added</b><small>{shortDate(e.created_at)}</small></div></div>
          </div>
          <div className="btn-line">
            <button className="btn-pill ghost" onClick={() => { setFormError(''); setEditing(true); }}>Edit details</button>
            <button className="btn-pill ghost" disabled={busy === 'active'} onClick={() => run('active',
              () => adminApi(`/employers/${id}`, { method: 'PUT', body: body({ active: !e.active }) }).then(loadEmployer),
              e.active ? 'Turned off. New customers can no longer choose this employer.' : 'Turned back on')}>
              {busy === 'active' ? <Spinner /> : e.active ? 'Turn off' : 'Turn back on'}
            </button>
            {e.deletable && <button className="btn-pill ghost red-text" onClick={() => setConfirmDelete(true)}>Delete</button>}
          </div>

          <Logins logins={e.logins} basePath={`/employers/${id}`} portal={`${window.location.origin}/employer`} who="employer" title="Employer logins"
            note="Their payroll staff see who pays from salary, download each pay date's list and tell you when they've sent the money at"
            empty="No logins yet. You can still send them the list yourself." placeholder="e.g. the payroll officer's name"
            onChanged={loadEmployer} onToast={setToast} />
        </section>

        <section>
          <h2 className="h2 first-desktop">Salary deductions</h2>
          {e.remittances.filter((x) => x.status === 'pending').map((x) => (
            <div key={x.id} className="setting-card remit-card">
              <div className="remit-head">
                <span className="row-icon"><Icon name="wallet" /></span>
                <div className="row-main"><b>{e.name} says they sent {money(x.amount_cents)}</b>
                  <small>Pay date {shortDate(x.pay_date)} · {x.count} payment{x.count === 1 ? '' : 's'}{x.reference ? ` · ref ${x.reference}` : ''} · {x.sent_by || 'Employer'}, {dateTime(x.created_at)}</small>
                  {x.note && <small className="remit-note">“{x.note}”</small>}
                </div>
              </div>
              <div className="btn-line">
                <button className="btn-pill" disabled={busy === `c${x.id}`} onClick={() => run(`c${x.id}`,
                  () => adminApi(`/employers/${id}/remittances/${x.id}/confirm`, { method: 'POST' }).then(() => { loadEmployer(); loadList(); }),
                  `${money(x.amount_cents)} from ${e.name} recorded`)}>
                  {busy === `c${x.id}` ? <Spinner /> : <><Icon name="check" size={15} /> Money is in</>}</button>
                <button className="btn-pill ghost" onClick={() => { setFormError(''); setRejectNote(''); setRejecting(x); }}>Not found</button>
              </div>
            </div>
          ))}
          <div className="setting-card payroll">
            <label className="setting-input payroll-date">
              <span><b>Pay date</b><small>Everything due by this date, plus anything overdue.</small></span>
              <input type="date" className="input date-input" value={through} onChange={(ev) => setThrough(ev.target.value)} aria-label="Pay date" />
            </label>
            {list === null ? <Skeleton h={90} /> : list.people.length === 0 ? (
              <p className="muted payroll-empty"><Icon name="check" size={16} /> Nothing to deduct for this pay date.</p>
            ) : (
              <>
                <div className="payroll-list">
                  {list.people.map((p) => (
                    <label key={p.user_id} className={'payroll-person' + (skip.has(p.user_id) ? ' off' : '')}>
                      <input type="checkbox" checked={!skip.has(p.user_id)} onChange={() => toggle(p.user_id)} aria-label={`Include ${p.full_name}`} />
                      <Avatar name={p.full_name} size={32} />
                      <span className="row-main"><b>{p.full_name}</b>
                        <small>{p.items.map((i) => `${i.store} ${shortDate(i.due_date)}${i.status === 'late' ? ' (overdue)' : ''}${i.sent_in ? ' (employer says sent)' : ''}`).join(' · ')}</small></span>
                      <b>{money(p.total_cents)}</b>
                    </label>
                  ))}
                </div>
                <div className="payroll-total"><span>Total to deduct</span><b>{money(list.total_cents)}</b></div>
                <div className="btn-line">
                  <button className="btn-pill" disabled={busy === 'pdf'} onClick={() => run('pdf', () => adminDownload(`/employers/${id}/payroll.pdf?through=${through}`))}>
                    {busy === 'pdf' ? <Spinner /> : <><Icon name="download" size={15} /> PDF</>}</button>
                  <button className="btn-pill ghost" disabled={busy === 'csv'} onClick={() => run('csv', () => adminDownload(`/employers/${id}/payroll.csv?through=${through}`))}>
                    {busy === 'csv' ? <Spinner /> : <><Icon name="download" size={15} /> Spreadsheet</>}</button>
                  <button className="btn-pill ghost" disabled={!chosen.length} onClick={() => { setFormError(''); setReference(''); setReceiving(true); }}>
                    <Icon name="check" size={15} /> Money received</button>
                </div>
              </>
            )}
            {formError && !editing && !receiving && !rejecting && <p className="error">{formError}</p>}
          </div>
          <p className="muted small payroll-how">{e.logins.some((l) => l.active)
            ? <>The employer downloads this list in their portal and tells you when they've sent the money; it shows above for you to check. If they pay without telling you, tick who was paid and press <b>Money received</b>.</>
            : <>Send the PDF or spreadsheet to the payroll contact before payday. When the money arrives, tick who was paid and press <b>Money received</b>.</>}
            {' '}Anyone the employer couldn't deduct from stays on the list and shows in Collections if it becomes overdue.</p>

          {e.remittances.some((x) => x.status !== 'pending') && (
            <>
              <h2 className="h2">Sent by the employer</h2>
              <div className="list-card">
                {e.remittances.filter((x) => x.status !== 'pending').map((x) => (
                  <div key={x.id} className="row">
                    <div className="row-main"><b>{money(x.status === 'confirmed' ? x.received_cents : x.amount_cents)} · pay date {shortDate(x.pay_date)}</b>
                      <small>{x.count} payment{x.count === 1 ? '' : 's'}{x.reference ? ` · ref ${x.reference}` : ''} · checked {dateTime(x.reviewed_at)}{x.reviewed_by ? ` by ${x.reviewed_by}` : ''}{x.review_note ? ` · ${x.review_note}` : ''}</small></div>
                    <span className={'chip ' + (x.status === 'confirmed' ? 'chip-green' : 'chip-red')}>{x.status === 'confirmed' ? 'Received' : 'Not found'}</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </section>
      </div>

      <Sheet open={editing} onClose={() => setEditing(false)} title="Edit employer">
        {editing && <EmployerForm employer={e} busy={busy === 'edit'} error={formError}
          onSave={(f) => run('edit', () => adminApi(`/employers/${id}`, { method: 'PUT', body: { ...f, active: e.active } }).then(loadEmployer), 'Saved')
            .then((ok) => ok && setEditing(false))} />}
      </Sheet>

      <Sheet open={receiving} onClose={() => setReceiving(false)} title="Money received">
        {receiving && (
          <form className="partner-form" onSubmit={(ev) => {
            ev.preventDefault();
            run('paid', () => adminApi(`/employers/${id}/payroll/paid`, { method: 'POST', body: {
              installmentIds: chosen.flatMap((p) => p.items.map((i) => i.id)), reference,
            } }).then((r) => { loadList(); loadEmployer(); return r; }), `Recorded ${money(chosenTotal)} from ${e.name}`)
              .then((ok) => ok && setReceiving(false));
          }}>
            <p className="pay-amount">{money(chosenTotal)}</p>
            <p className="muted">From {e.name} for {chosen.length} customer{chosen.length === 1 ? '' : 's'}: {chosen.map((p) => p.full_name).join(', ')}.
              {skip.size > 0 && ` ${skip.size} not included.`} Their payments are marked paid and any paused cards are unlocked.</p>
            <label className="field"><span className="field-label">Reference (optional)</span>
              <input className="input" value={reference} maxLength={80} onChange={(ev) => setReference(ev.target.value)} placeholder="e.g. transfer number" /></label>
            {formError && <p className="error">{formError}</p>}
            <button className="btn-primary" disabled={busy === 'paid'}>{busy === 'paid' ? <Spinner /> : 'Mark as paid'}</button>
          </form>
        )}
      </Sheet>

      <Sheet open={!!rejecting} onClose={() => setRejecting(null)} title="Money not found">
        {rejecting && (
          <form className="partner-form" onSubmit={(ev) => {
            ev.preventDefault();
            run('reject', () => adminApi(`/employers/${id}/remittances/${rejecting.id}/reject`, { method: 'POST', body: { note: rejectNote } }).then(loadEmployer),
              'Marked not found. The employer sees your note.').then((ok) => ok && setRejecting(null));
          }}>
            <p className="muted">Nothing is marked paid. {e.name} sees your note in their portal and can send it again.</p>
            <label className="field"><span className="field-label">Note for the employer</span>
              <input className="input" autoFocus value={rejectNote} maxLength={200} onChange={(ev) => setRejectNote(ev.target.value)} placeholder="e.g. Nothing has arrived in our account yet" /></label>
            {formError && <p className="error">{formError}</p>}
            <button className="btn-primary" disabled={busy === 'reject' || rejectNote.trim().length < 3}>{busy === 'reject' ? <Spinner /> : 'Send note'}</button>
          </form>
        )}
      </Sheet>

      <Sheet open={confirmDelete} onClose={() => setConfirmDelete(false)} title={`Delete ${e.name}?`}>
        {confirmDelete && (
          <div className="partner-form">
            <p className="muted">No customers work here, so it can be deleted completely, along with its logins.</p>
            {formError && <p className="error">{formError}</p>}
            <button className="btn-danger wide" disabled={busy === 'delete'} onClick={() => run('delete', () => adminApi(`/employers/${id}`, { method: 'DELETE' }))
              .then((ok) => ok && nav('/admin/employers', { replace: true, state: { toast: `${e.name} deleted` } }))}>
              {busy === 'delete' ? <Spinner /> : 'Delete employer'}</button>
          </div>
        )}
      </Sheet>
      <Toast msg={toast} />
    </>
  );
}
