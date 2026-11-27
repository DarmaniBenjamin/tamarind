import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, session, useConfig } from '../api.js';
import { Icon, Spinner, Wordmark } from '../ui.jsx';

const KEYS = [['1', ''], ['2', 'ABC'], ['3', 'DEF'], ['4', 'GHI'], ['5', 'JKL'], ['6', 'MNO'],
  ['7', 'PQRS'], ['8', 'TUV'], ['9', 'WXYZ']];

export default function Login() {
  const nav = useNavigate();
  const config = useConfig();
  const demo = !!config?.demo;
  const [forgot, setForgot] = useState(false);
  const [phone, setPhone] = useState(session.phone || '');
  const [step, setStep] = useState(session.phone ? 'passcode' : 'phone');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  // Message left by a forced sign-out (e.g. the account was blocked).
  const [notice] = useState(() => {
    try { const n = sessionStorage.getItem('tm_notice'); sessionStorage.removeItem('tm_notice'); return n || ''; } catch { return ''; }
  });
  const [shake, setShake] = useState(false);
  const [checking, setChecking] = useState(false);

  // New number: go to sign-up. Known number: ask for the passcode.
  const continuePhone = async () => {
    if (phone.replace(/\D/g, '').length < 7) return;
    setChecking(true);
    setError('');
    try {
      const r = await api('/auth/check', { method: 'POST', body: { phone } });
      if (r.exists) setStep('passcode');
      else nav('/signup', { state: { phone } });
    } catch (e) {
      setError(e.message);
    }
    setChecking(false);
  };

  useEffect(() => {
    if (code.length !== 4) return;
    api('/auth/login', { method: 'POST', body: { phone, passcode: code } })
      .then((d) => {
        session.token = d.token;
        session.phone = phone;
        nav('/', { replace: true });
      })
      .catch((e) => {
        setError(e.message);
        setShake(true);
        setTimeout(() => { setShake(false); setCode(''); }, 450);
      });
  }, [code]); // eslint-disable-line react-hooks/exhaustive-deps

  const press = (k) => {
    setError('');
    if (navigator.vibrate) navigator.vibrate(8); // light tap feel on Android
    setCode((c) => (c.length < 4 ? c + k : c));
  };
  const del = () => setCode((c) => c.slice(0, -1));

  // On a computer, the number keys and Backspace work too.
  useEffect(() => {
    if (step !== 'passcode') return undefined;
    const onKey = (e) => {
      if (/^[0-9]$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace') del();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [step]); // eslint-disable-line react-hooks/exhaustive-deps

  if (step === 'phone') {
    return (
      <div className="login">
        <Link to="/welcome" className="icon-btn login-back" aria-label="Back to home"><Icon name="back" /></Link>
        <div className="login-brand"><Wordmark size={40} /></div>
        <p className="login-tag">Shop now. Pay in 4.<br />No hidden fees.</p>
        {notice && <p className="login-notice"><Icon name="lock" size={18} /> {notice}</p>}
        <form className="login-phone" onSubmit={(e) => { e.preventDefault(); continuePhone(); }}>
          <label htmlFor="phone">Mobile number</label>
          <div className="phone-input">
            <span>+1</span>
            <input id="phone" inputMode="tel" autoFocus placeholder="473 000 0000"
              value={phone} onChange={(e) => setPhone(e.target.value.replace(/[^\d ]/g, ''))} />
          </div>
          {error && <p className="error">{error}</p>}
          <button className="btn-primary" type="submit" disabled={checking}>{checking ? <Spinner /> : 'Continue'}</button>
          <p className="muted small center">New here? Enter your number to apply.</p>
          {demo && <p className="muted small center">Demo login: 473 000 0000 · passcode 1234</p>}
        </form>
      </div>
    );
  }

  return (
    <div className="login passcode">
      <div className="passcode-top">
        {notice && !error && <p className="login-notice"><Icon name="lock" size={18} /> {notice}</p>}
        <h1>Enter your passcode</h1>
        <div className={'dots' + (shake ? ' shake' : '')}>
          {[0, 1, 2, 3].map((i) => <span key={i} className={i < code.length ? 'on' : ''} />)}
        </div>
        {error ? <p className="error">{error}</p> : <p className="spacer only-pointer">You can also type it on your keyboard.</p>}
        <button className="link" onClick={() => { session.phone = null; setPhone(''); setCode(''); setStep('phone'); }}>
          Not you? Use another number
        </button>
        <button className="link forgot-link" onClick={() => setForgot((f) => !f)}>Forgot your passcode?</button>
        {forgot && (
          <p className="forgot-note">
            {config?.support
              ? <>Contact Tamarind on <b>{config.support}</b>. We'll check it's you and give you a temporary passcode.</>
              : "Contact Tamarind. We'll check it's you and give you a temporary passcode."}
          </p>
        )}
      </div>
      <div className="keypad">
        {KEYS.map(([k, sub]) => (
          <button key={k} onClick={() => press(k)}><b>{k}</b><small>{sub}</small></button>
        ))}
        <span />
        <button onClick={() => press('0')}><b>0</b></button>
        <button className="key-del" onClick={del} aria-label="Delete">
          <Icon name="back" size={26} />
        </button>
      </div>
    </div>
  );
}
