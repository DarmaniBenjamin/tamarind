import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useLive } from '../live.js';
import { api, money, session, useDemo } from '../api.js';
import { Avatar, Icon, Sheet, Skeleton, Toast, TopBar } from '../ui.jsx';
import { SignedDocView, downloadPdf } from './SignDoc.jsx';
import { PasscodeForm } from './Passcode.jsx';

export default function Account() {
  const nav = useNavigate();
  const [me, setMe] = useState(null);
  const demo = useDemo();
  const [toast, setToast] = useState('');

  const [docs, setDocs] = useState([]); // signed agreements
  const [open, setOpen] = useState(null); // signed agreement being viewed
  const [downloading, setDownloading] = useState(false);
  const [changing, setChanging] = useState(false); // change passcode sheet
  useEffect(() => { api('/me').then(setMe).catch(() => {}); api('/me/agreements').then(setDocs).catch(() => {}); }, []);

  const view = async (a) => {
    try { setOpen(await api(`/me/agreements/${a.id}`)); } catch (e) { setToast(e.message); setTimeout(() => setToast(''), 2500); }
  };
  const download = async (id) => {
    setDownloading(true);
    try { await downloadPdf(`/api/me/agreements/${id}/pdf`, session.token); } catch (e) { setToast(e.message); setTimeout(() => setToast(''), 2500); }
    setDownloading(false);
  };

  const runDaily = async () => {
    const r = await api('/sim/run-daily', { method: 'POST' });
    setToast(r.plansMarkedLate ? `${r.plansMarkedLate} plan(s) marked late, cards frozen` : 'No missed payments today');
    setTimeout(() => setToast(''), 2500);
  };

  const logout = () => { session.token = null; nav('/login', { replace: true }); };

  useLive(() => { api('/me').then(setMe).catch(() => {}); api('/me/agreements').then(setDocs).catch(() => {}); }); // live updates

  return (
    <>
      <div className="hero-bg short" />
      <TopBar title="Account" />
      <div className="pad split">
        <section>
        {!me ? <Skeleton h={120} /> : (
          <div className="profile">
            <Avatar name={me.name} color="var(--violet)" size={64} />
            <div>
              <h2>{me.name}</h2>
              <p className="muted">+1 {me.phone.replace(/(\d{3})(\d{3})(\d{4})/, '$1 $2 $3')}</p>
              <span className={'chip ' + (me.status === 'approved' ? 'chip-green' : 'chip-red')}>{me.status}</span>
            </div>
          </div>
        )}

        {me?.owedToYou > 0 && (
          <div className="list-card row owed-row">
            <span className="row-icon"><Icon name="check" /></span>
            <div className="row-main"><b>Tamarind owes you {money(me.owedToYou)}</b><small>From a refund. We'll pay it back to you. Contact us if you haven't heard from us.</small></div>
          </div>
        )}
        {me && me.limit === null && (
          <Link to="/verify" className="list-card row verify-row">
            <span className="row-icon"><Icon name="lock" /></span>
            <div className="row-main"><b>Verify your ID</b><small>Unlocks your card and purchasing power</small></div>
            <Icon name="chevron" size={18} />
          </Link>
        )}
        {me && me.limit !== null && (
          <div className="list-card">
            <div className="row"><div className="row-main"><b>Spending limit</b><small>Grows as you pay on time</small></div><b>{money(me.limit, { whole: true })}</b></div>
            <div className="row"><div className="row-main"><b>Available now</b><small>Limit minus what you owe</small></div><b>{money(me.power, { whole: true })}</b></div>
            <div className="row"><div className="row-main"><b>Employer</b><small>{me.employer || 'Not linked'}</small></div></div>
            <div className="row">
              <div className="row-main"><b>Salary deduction</b><small>Payments come out of your pay on payday</small></div>
              <span className={'chip ' + (me.salaryDeduction ? 'chip-green' : 'chip-violet')}>{me.salaryDeduction ? 'On' : 'Off'}</span>
            </div>
          </div>
        )}

        {docs.length > 0 && (
          <>
            <h2 className="h2">Agreements</h2>
            <div className="list-card">
              {docs.map((a) => (
                <button key={a.id} className="row" onClick={() => view(a)}>
                  <span className="row-icon"><Icon name="doc" /></span>
                  <div className="row-main"><b>{a.title}</b><small>Signed {new Date(a.accepted_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })} · v{a.version}</small></div>
                  <Icon name="chevron" size={18} />
                </button>
              ))}
            </div>
          </>
        )}
        </section>

        <section>
        {demo && (<>
        <h2 className="h2 first-desktop">Demo tools</h2>
        <div className="list-card">
          <a className="row" href="/terminal" target="_blank" rel="noreferrer">
            <span className="row-icon"><Icon name="store" /></span>
            <div className="row-main"><b>Store terminal</b><small>Swipe your card like a shop would</small></div>
            <Icon name="chevron" size={18} />
          </a>
          <button className="row" onClick={runDaily}>
            <span className="row-icon"><Icon name="clock" /></span>
            <div className="row-main"><b>Run daily check</b><small>Marks missed payments late and freezes cards</small></div>
            <Icon name="chevron" size={18} />
          </button>
        </div>
        </>)}

        <h2 className={'h2' + (demo ? '' : ' first-desktop')}>Security</h2>
        <div className="list-card">
          <button className="row" onClick={() => setChanging(true)}>
            <span className="row-icon"><Icon name="lock" /></span>
            <div className="row-main"><b>Change passcode</b><small>The 4 digits you log in with</small></div>
            <Icon name="chevron" size={18} />
          </button>
        </div>

        <button className="btn-ghost" onClick={logout}>Log out</button>
        </section>
      </div>
      <Sheet open={changing} onClose={() => setChanging(false)} title="Change passcode">
        {changing && <PasscodeForm onDone={() => { setChanging(false); setToast('Passcode changed'); setTimeout(() => setToast(''), 2500); }} />}
      </Sheet>
      <Sheet open={!!open} onClose={() => setOpen(null)} title={open?.doc?.title || 'Agreement'}>
        {open && <SignedDocView data={open} downloading={downloading} onDownload={() => download(open.id)} />}
      </Sheet>
      <Toast msg={toast} />
    </>
  );
}
