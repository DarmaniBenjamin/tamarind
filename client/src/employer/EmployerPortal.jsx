// Employer portal (/employer): payroll staff see who pays Tamarind from their salary, download each
// pay date's deduction list, tell Tamarind when they've sent the money, and see what was received.
// Logins are made by Tamarind in the admin portal (Employers > employer > Add login).
import { useEffect, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { money, shortDate, useDemo } from '../api.js';
import { Avatar, Icon, Sheet, Skeleton, Spinner, Toast, Wordmark } from '../ui.jsx';
import { dateTime } from '../admin/adminApi.js';
import '../store/store.css';
import './employer.css';

export const employerSession = {
  get token() { return localStorage.getItem('tm_employer_token'); },
  set token(v) { v ? localStorage.setItem('tm_employer_token', v) : localStorage.removeItem('tm_employer_token'); },
};

const loggedOut = (msg) => {
  employerSession.token = null;
  try { sessionStorage.setItem('tm_employer_notice', msg || ''); } catch { /* storage unavailable */ }
  window.location.href = '/employer/login';
};

async function employerApi(path, { method = 'GET', body } = {}) {
  const res = await fetch(`/api/employer${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(employerSession.token ? { Authorization: `Bearer ${employerSession.token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== '/login') loggedOut(data.error);
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

async function employerDownload(path) {
  const res = await fetch(`/api/employer${path}`, { headers: { Authorization: `Bearer ${employerSession.token}` } });
  if (res.status === 401) return loggedOut('');
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Could not download the file');
  const blob = await res.blob();
  const name = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '')?.[1] || 'download';
  const href = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = href;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}

export function EmployerLogin() {
  const nav = useNavigate();
  const demo = useDemo();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(() => {
    try {
      const n = sessionStorage.getItem('tm_employer_notice');
      sessionStorage.removeItem('tm_employer_notice');
      return n && n !== 'Please log in again' ? n : '';
    } catch { return ''; }
  });
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const d = await employerApi('/login', { method: 'POST', body: { email, password } });
      employerSession.token = d.token;
      nav('/employer', { replace: true });
    } catch (err) { setError(err.message); }
    setBusy(false);
  };

  return (
    <div className="login admin-login">
      <div className="login-brand"><Wordmark size={36} /><span className="admin-badge employer-badge">Employer</span></div>
      <form className="login-phone" onSubmit={submit}>
        <p className="muted center store-login-note">Log in to see your staff's Tamarind salary deductions.</p>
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
        <p className="muted small center">{demo ? 'Demo: employer@tamarind.test · employer1234' : 'No login? Ask Tamarind to set one up for your payroll team.'}</p>
      </form>
    </div>
  );
}

const todayInGrenada = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Grenada' });
const STATUS = {
  pending: ['chip-violet', 'Checking'],
  confirmed: ['chip-green', 'Received'],
  rejected: ['chip-red', 'Not found'],
};

export default function EmployerPortal() {
  const nav = useNavigate();
  const [me, setMe] = useState(null);
  const [through, setThrough] = useState(todayInGrenada());
  const [d, setD] = useState(null);
  const [skip, setSkip] = useState(new Set()); // employees the payroll couldn't deduct from
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState({ reference: '', note: '' });
  const [leaving, setLeaving] = useState(null); // employee who no longer works here
  const [leaveNote, setLeaveNote] = useState('');

  const load = () => employerApi(`/summary?through=${through}`).then((x) => { setD(x); setError(''); }).catch((e) => setError(e.message));
  useEffect(() => { if (employerSession.token) employerApi('/me').then(setMe).catch(() => {}); }, []);
  useEffect(() => {
    if (!employerSession.token || !/^\d{4}-\d{2}-\d{2}$/.test(through)) return;
    setSkip(new Set());
    load();
  }, [through]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!employerSession.token) return <Navigate to="/employer/login" replace />;
  const logout = () => { employerSession.token = null; nav('/employer/login', { replace: true }); };
  const flash = (m) => { setToast(m); setTimeout(() => setToast(''), 3500); };
  const run = async (key, fn, msg) => {
    setBusy(key);
    setError('');
    try { await fn(); if (msg) flash(msg); return true; } catch (e) { setError(e.message); return false; } finally { setBusy(''); }
  };

  // Payments already reported as sent (waiting for Tamarind) can't be sent again.
  const people = (d?.list.people || []).map((p) => {
    const open = p.items.filter((i) => !i.sent_in);
    return { ...p, open, openCents: open.reduce((s, i) => s + i.amount_cents, 0) };
  });
  const chosen = people.filter((p) => p.open.length && !skip.has(p.user_id));
  const chosenTotal = chosen.reduce((s, p) => s + p.openCents, 0);
  const toggle = (uid) => { const n = new Set(skip); n.has(uid) ? n.delete(uid) : n.add(uid); setSkip(n); };

  return (
    <div className="admin store-portal employer-portal">
      <header className="admin-top">
        <div className="admin-brand"><Wordmark size={22} /><span className="admin-badge employer-badge">Employer</span></div>
        <div className="store-name">{me ? <><span className="row-icon small-icon"><Icon name="briefcase" size={16} /></span><b>{me.employer}</b></> : null}</div>
        <div className="admin-user">
          <span className="muted small admin-name" title={me?.name}>{me?.name}</span>
          <button className="admin-logout" onClick={logout}>Log out</button>
        </div>
      </header>

      <main className="admin-main">
        {!d ? (error ? <p className="error">{error}</p> : <Skeleton h={320} />) : (
          <div className="admin-cols">
            <section>
              <h1 className="admin-title">Salary deductions</h1>
              <div className="setting-card payroll">
                <label className="setting-input payroll-date">
                  <span><b>Pay date</b><small>Everything due by this date, plus anything overdue.</small></span>
                  <input type="date" className="input date-input" value={through} onChange={(e) => setThrough(e.target.value)} aria-label="Pay date" />
                </label>
                {people.length === 0 ? (
                  <p className="muted payroll-empty"><Icon name="check" size={16} /> Nothing to deduct for this pay date.</p>
                ) : (
                  <>
                    <div className="payroll-list">
                      {people.map((p) => {
                        const waiting = !p.open.length;
                        return (
                          <label key={p.user_id} className={'payroll-person' + (waiting || skip.has(p.user_id) ? ' off' : '')}>
                            <input type="checkbox" disabled={waiting} checked={!waiting && !skip.has(p.user_id)} onChange={() => toggle(p.user_id)} aria-label={`Deducted from ${p.full_name}`} />
                            <Avatar name={p.full_name} size={32} />
                            <span className="row-main"><b>{p.full_name}</b>
                              <small>{waiting ? 'Sent. Tamarind is checking it arrived.'
                                : p.items.map((i) => `Due ${shortDate(i.due_date)}${i.status === 'late' ? ' (overdue)' : ''}${i.sent_in ? ' (sent)' : ''}`).join(' · ')}</small></span>
                            <b>{money(waiting ? p.total_cents : p.openCents)}</b>
                          </label>
                        );
                      })}
                    </div>
                    <div className="payroll-total"><span>Total to deduct</span><b>{money(d.list.total_cents)}</b></div>
                    <div className="btn-line">
                      <button className="btn-pill" disabled={busy === 'pdf'} onClick={() => run('pdf', () => employerDownload(`/payroll.pdf?through=${through}`))}>
                        {busy === 'pdf' ? <Spinner /> : <><Icon name="download" size={15} /> PDF</>}</button>
                      <button className="btn-pill ghost" disabled={busy === 'csv'} onClick={() => run('csv', () => employerDownload(`/payroll.csv?through=${through}`))}>
                        {busy === 'csv' ? <Spinner /> : <><Icon name="download" size={15} /> Spreadsheet</>}</button>
                      <button className="btn-pill ghost" disabled={!chosen.length} onClick={() => { setError(''); setSent({ reference: '', note: '' }); setSending(true); }}>
                        <Icon name="send" size={15} /> We've sent the money</button>
                    </div>
                  </>
                )}
                {error && !sending && !leaving && <p className="error">{error}</p>}
              </div>
              <p className="muted small payroll-how">Take these amounts from each person's pay, then send the total to Tamarind. Untick anyone you couldn't deduct from, and press <b>We've sent the money</b>. Tamarind checks it arrived and the payments show as received below.</p>
              {d.pay_to && (
                <div className="list-card pay-to">
                  <div className="row"><span className="row-icon"><Icon name="wallet" /></span>
                    <div className="row-main"><small>Send the money to</small><b className="pre">{d.pay_to}</b></div></div>
                </div>
              )}
            </section>

            <section>
              <div className="admin-grid three first-desktop">
                <div className="kpi"><span className="kpi-label">On salary deduction</span><span className="kpi-value">{d.employees.length}</span><span className="kpi-note">Of your staff</span></div>
                <div className="kpi"><span className="kpi-label">Due by pay date</span><span className="kpi-value">{money(d.list.total_cents)}</span><span className="kpi-note">{d.list.count} payment{d.list.count === 1 ? '' : 's'}</span></div>
                <div className="kpi"><span className="kpi-label">Received this month</span><span className="kpi-value">{money(d.received_month_cents)}</span><span className="kpi-note">By Tamarind</span></div>
              </div>

              <h2 className="h2">Money you've sent</h2>
              <div className="list-card">
                {d.remittances.length === 0 && <p className="muted">Nothing yet. When you send a payment, it shows here until Tamarind confirms it.</p>}
                {d.remittances.map((x) => (
                  <div key={x.id} className="row">
                    <span className="row-icon"><Icon name="send" /></span>
                    <div className="row-main"><b>{money(x.status === 'confirmed' ? x.received_cents : x.amount_cents)} · pay date {shortDate(x.pay_date)}</b>
                      <small>{x.count} payment{x.count === 1 ? '' : 's'}{x.reference ? ` · ref ${x.reference}` : ''} · {x.sent_by || 'You'}, {dateTime(x.created_at)}</small>
                      {x.status === 'rejected' && <small className="red">Tamarind: {x.review_note}</small>}</div>
                    <span className={'chip ' + STATUS[x.status][0]}>{STATUS[x.status][1]}</span>
                  </div>
                ))}
              </div>

              <h2 className="h2">Staff on salary deduction</h2>
              <div className="list-card">
                {d.employees.length === 0 && <p className="muted">None of your staff pay Tamarind from their salary yet.</p>}
                {d.employees.map((e) => (
                  <div key={e.id} className="row login-row">
                    <Avatar name={e.full_name} size={36} />
                    <div className="row-main"><b>{e.full_name}</b>
                      <small>{e.phone.replace(/(\d{3})(\d{3})(\d{4})/, '$1-$2-$3')}{e.id_last4 ? ` · ID …${e.id_last4}` : ''} · {e.left_cents ? `${money(e.left_cents)} left${e.next_due ? ` · next ${shortDate(e.next_due)}` : ''}` : 'Nothing owed'}{e.overdue ? ' · overdue' : ''}</small></div>
                    <div className="agreement-actions">
                      <button className="btn-pill small ghost" disabled={busy === `a${e.id}`} onClick={() => run(`a${e.id}`, () => employerDownload(`/employees/${e.id}/authority.pdf`))}>
                        {busy === `a${e.id}` ? <Spinner /> : <><Icon name="doc" size={15} /> Consent</>}</button>
                      <button className="btn-pill small ghost" onClick={() => { setError(''); setLeaveNote(''); setLeaving(e); }}>Left the job</button>
                    </div>
                  </div>
                ))}
              </div>

              {d.received.length > 0 && (
                <>
                  <h2 className="h2">Received by Tamarind</h2>
                  <div className="list-card">
                    {d.received.map((r) => (
                      <div key={r.id} className="row">
                        <span className="row-icon"><Icon name="check" /></span>
                        <div className="row-main"><b>{r.full_name}</b><small>{dateTime(r.paid_at)}</small></div>
                        <b>{money(r.amount_cents)}</b>
                      </div>
                    ))}
                  </div>
                </>
              )}
              {d.support && <p className="muted small employer-help">Questions? Contact Tamarind: {d.support}</p>}
            </section>
          </div>
        )}
      </main>

      <Sheet open={sending} onClose={() => setSending(false)} title="We've sent the money">
        {sending && (
          <form className="partner-form" onSubmit={(e) => {
            e.preventDefault();
            run('send', () => employerApi('/remittances', { method: 'POST', body: {
              payDate: through, installmentIds: chosen.flatMap((p) => p.open.map((i) => i.id)), ...sent,
            } }).then(load), `Sent. Tamarind will confirm ${money(chosenTotal)} once it arrives.`).then((ok) => ok && setSending(false));
          }}>
            <p className="pay-amount">{money(chosenTotal)}</p>
            <p className="muted">Deducted from {chosen.length} employee{chosen.length === 1 ? '' : 's'}: {chosen.map((p) => p.full_name).join(', ')}.
              {people.length - chosen.length > 0 && ` ${people.length - chosen.length} not included.`}</p>
            <label className="field"><span className="field-label">Transfer or cheque number (optional)</span>
              <input className="input" value={sent.reference} maxLength={80} onChange={(e) => setSent({ ...sent, reference: e.target.value })} placeholder="Helps Tamarind find the payment" /></label>
            <label className="field"><span className="field-label">Note for Tamarind (optional)</span>
              <input className="input" value={sent.note} maxLength={300} onChange={(e) => setSent({ ...sent, note: e.target.value })} placeholder="e.g. One employee was on leave" /></label>
            {error && <p className="error">{error}</p>}
            <button className="btn-primary" disabled={busy === 'send'}>{busy === 'send' ? <Spinner /> : 'Tell Tamarind'}</button>
          </form>
        )}
      </Sheet>

      <Sheet open={!!leaving} onClose={() => setLeaving(null)} title={leaving ? `${leaving.full_name} left?` : ''}>
        {leaving && (
          <form className="partner-form" onSubmit={(e) => {
            e.preventDefault();
            run('left', () => employerApi(`/employees/${leaving.id}/left`, { method: 'POST', body: { note: leaveNote } }),
              "Thanks. Tamarind will stop the deductions and collect another way.").then((ok) => ok && setLeaving(null));
          }}>
            <p className="muted">Tamarind is told straight away and takes them off your deduction list. Keep deducting until they're off it.</p>
            <label className="field"><span className="field-label">Last day or other details (optional)</span>
              <input className="input" autoFocus value={leaveNote} maxLength={200} onChange={(e) => setLeaveNote(e.target.value)} placeholder="e.g. Last day was 30 November" /></label>
            {error && <p className="error">{error}</p>}
            <button className="btn-primary" disabled={busy === 'left'}>{busy === 'left' ? <Spinner /> : 'Tell Tamarind'}</button>
          </form>
        )}
      </Sheet>
      <Toast msg={toast} />
    </div>
  );
}
