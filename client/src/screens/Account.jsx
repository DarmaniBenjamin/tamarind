import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useLive } from '../live.js';
import { api, money, session } from '../api.js';
import { Avatar, Icon, Skeleton, Toast, TopBar } from '../ui.jsx';

export default function Account() {
  const nav = useNavigate();
  const [me, setMe] = useState(null);
  const [toast, setToast] = useState('');

  useEffect(() => { api('/me').then(setMe).catch(() => {}); }, []);

  const runDaily = async () => {
    const r = await api('/sim/run-daily', { method: 'POST' });
    setToast(r.plansMarkedLate ? `${r.plansMarkedLate} plan(s) marked late, cards frozen` : 'No missed payments today');
    setTimeout(() => setToast(''), 2500);
  };

  const logout = () => { session.token = null; nav('/login', { replace: true }); };

  useLive(() => { api('/me').then(setMe).catch(() => {}); }); // live updates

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

        {me && me.limit === null && (
          <Link to="/verify" className="list-card row verify-row">
            <span className="row-icon"><Icon name="lock" /></span>
            <div className="row-main"><b>Verify your ID</b><small>Unlocks your card, purchasing power and payments</small></div>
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
        </section>

        <section>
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

        <button className="btn-ghost" onClick={logout}>Log out</button>
        </section>
      </div>
      <Toast msg={toast} />
    </>
  );
}
