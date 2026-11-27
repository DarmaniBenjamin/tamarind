// New customer application: a few short steps, one question group per screen.
import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { api, getConfig, money, session } from '../api.js';
import { Icon, Spinner, Wordmark } from '../ui.jsx';
import { IdPhotos } from './IdPhotos.jsx';
import { SignDocument } from './SignDoc.jsx';

const PARISHES = ['St. George', 'St. Andrew', 'St. David', 'St. Patrick', 'St. Mark', 'St. John', 'Carriacou & Petite Martinique'];
const ID_TYPES = [['national_id', 'National ID'], ['passport', 'Passport'], ['drivers_licence', "Driver's licence"]];
const STEPS = ['phone', 'code', 'about', 'id', 'work', 'passcode', 'review', 'terms', 'photos', 'done'];
const KEYS = [['1', ''], ['2', 'ABC'], ['3', 'DEF'], ['4', 'GHI'], ['5', 'JKL'], ['6', 'MNO'], ['7', 'PQRS'], ['8', 'TUV'], ['9', 'WXYZ']];

const digits = (s) => String(s || '').replace(/\D/g, '');
const tenDigits = (s) => { const d = digits(s); return d.length === 11 && d.startsWith('1') ? d.slice(1) : d; };
const prettyPhone = (p) => tenDigits(p).replace(/(\d{3})(\d{3})(\d{4})/, '$1 $2 $3');
const age = (dob) => {
  const d = new Date(dob + 'T12:00:00'); const t = new Date();
  let a = t.getFullYear() - d.getFullYear();
  if (t.getMonth() < d.getMonth() || (t.getMonth() === d.getMonth() && t.getDate() < d.getDate())) a -= 1;
  return a;
};

function Field({ label, hint, children }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

// 4-digit passcode entry with the same keypad as the login screen.
function PasscodePad({ value, onChange, error }) {
  const press = (k) => { if (navigator.vibrate) navigator.vibrate(8); if (value.length < 4) onChange(value + k); };
  useEffect(() => {
    const onKey = (e) => {
      if (/^[0-9]$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace') onChange(value.slice(0, -1));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  return (
    <>
      <div className={'dots' + (error ? ' shake' : '')}>
        {[0, 1, 2, 3].map((i) => <span key={i} className={i < value.length ? 'on' : ''} />)}
      </div>
      <div className="keypad">
        {KEYS.map(([k, sub]) => <button type="button" key={k} onClick={() => press(k)}><b>{k}</b><small>{sub}</small></button>)}
        <span />
        <button type="button" onClick={() => press('0')}><b>0</b></button>
        <button type="button" className="key-del" onClick={() => onChange(value.slice(0, -1))} aria-label="Delete"><Icon name="back" size={26} /></button>
      </div>
    </>
  );
}

export default function Signup() {
  const nav = useNavigate();
  const location = useLocation();
  const startPhone = location.state?.phone || '';
  const [step, setStep] = useState(startPhone ? 'about' : 'phone');
  const [codes, setCodes] = useState(false); // sign-up texts a code (switched on in admin Settings)
  const steps = codes ? STEPS : STEPS.filter((s) => s !== 'code');
  const [dir, setDir] = useState('fwd');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [employers, setEmployers] = useState([]);
  const [demoCode, setDemoCode] = useState('');
  const [sentBy, setSentBy] = useState(null);      // where the last code went: { channel: 'sms' } or { channel: 'email', email }
  const [emailMode, setEmailMode] = useState(false); // showing "get the code by email"
  const [codeEmail, setCodeEmail] = useState('');
  const [resendIn, setResendIn] = useState(0);
  const [pass1, setPass1] = useState('');
  const [pass2, setPass2] = useState('');
  const [f, setF] = useState({
    phone: startPhone, code: '', firstName: '', lastName: '', email: '', dob: '', parish: '',
    idType: 'national_id', idNumber: '', employerId: '', employerOther: '', monthlyIncome: '',
    salaryDeduction: true,
  });
  const set = (k) => (e) => setF((v) => ({ ...v, [k]: e && e.target ? (e.target.type === 'checkbox' ? e.target.checked : e.target.value) : e }));

  const [terms, setTerms] = useState(null); // Account Terms, signed before the account is created
  useEffect(() => { api('/auth/employers').then(setEmployers).catch(() => {}); }, []);
  useEffect(() => { api('/auth/terms').then(setTerms).catch(() => {}); }, []);
  useEffect(() => {
    getConfig().then((c) => {
      setCodes(!!c.phoneCodes);
      if (c.phoneCodes && startPhone) { setStep('code'); sendCode(startPhone); }
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (resendIn <= 0) return undefined;
    const t = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  const go = (to, direction = 'fwd') => { setError(''); setDir(direction); setStep(to); window.scrollTo(0, 0); };
  const idx = steps.indexOf(step);
  const back = () => {
    if (step === 'passcode' && pass1.length === 4) { setPass1(''); setPass2(''); setError(''); return; }
    if (step === 'photos') return; // application is already sent
    if (idx === 0 || (startPhone && step === (codes ? 'code' : 'about'))) return nav('/login');
    go(steps[idx - 1], 'back');
  };

  async function sendCode(phone = f.phone, email = '') {
    setBusy(true); setError('');
    try {
      const r = await api('/auth/otp', { method: 'POST', body: email ? { phone, channel: 'email', email } : { phone } });
      setDemoCode(r.demoCode || '');
      setSentBy(email ? { channel: 'email', email } : { channel: 'sms' });
      if (email) { setEmailMode(false); setF((v) => ({ ...v, email: v.email || email })); }
      setResendIn(30);
      return true;
    } catch (e) { setError(e.message); return e.status === 502 ? 'not-sent' : false; } finally { setBusy(false); }
  }

  const run = async (fn) => { setBusy(true); setError(''); try { await fn(); } catch (e) { setError(e.message); } setBusy(false); };

  // ---- Step checks ----
  const next = {
    phone: () => run(async () => {
      if (tenDigits(f.phone).length !== 10) throw new Error('Enter your 10-digit number');
      const r = await api('/auth/check', { method: 'POST', body: { phone: f.phone } });
      if (r.exists) { session.phone = tenDigits(f.phone); nav('/login', { replace: true }); return; }
      if (!codes) return go('about');
      const sent = await sendCode();
      if (sent === true) return go('code');
      if (sent === 'not-sent') { // the text couldn't be sent: go on and offer email instead
        go('code');
        setEmailMode(true);
        setError("We couldn't text a code to that number. Get it by email instead.");
      }
    }),
    code: () => run(async () => {
      if (digits(f.code).length !== 6) throw new Error('Enter the 6-digit code');
      await api('/auth/verify', { method: 'POST', body: { phone: f.phone, code: digits(f.code) } });
      go('about');
    }),
    about: () => {
      if (f.firstName.trim().length < 2 || f.lastName.trim().length < 2) return setError('Enter your first and last name');
      if (f.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email)) return setError('Check your email address');
      if (!f.dob) return setError('Enter your date of birth');
      if (age(f.dob) < 18) return setError('You must be 18 or older to apply');
      if (!f.parish) return setError('Choose your parish');
      go('id');
    },
    id: () => {
      if (!/^[A-Za-z0-9-]{5,20}$/.test(f.idNumber.trim())) return setError('Check your ID number');
      go('work');
    },
    work: () => {
      if (!f.employerId) return setError('Choose where you work');
      if (f.employerId === 'other' && f.employerOther.trim().length < 2) return setError('Tell us where you work');
      if (!(Number(f.monthlyIncome) >= 500)) return setError('Enter your monthly income (at least EC$500)');
      go('passcode');
    },
  };

  const onPass = (v) => {
    setError('');
    if (pass1.length < 4) {
      setPass1(v);
      if (v.length === 4 && (/^(\d)\1{3}$/.test(v) || ['1234', '4321', '0123', '9876'].includes(v))) {
        setError('That passcode is too easy to guess. Try another.');
        setTimeout(() => setPass1(''), 500);
      }
      return;
    }
    setPass2(v);
    if (v.length === 4) {
      if (v === pass1) setTimeout(() => go('review'), 250);
      else { setError("Passcodes don't match. Try again."); setTimeout(() => { setPass1(''); setPass2(''); }, 600); }
    }
  };

  const submit = ({ signature, read }) => run(async () => {
    const partner = f.employerId && f.employerId !== 'other';
    const r = await api('/auth/signup', {
      method: 'POST',
      body: {
        ...f, code: digits(f.code), idNumber: f.idNumber.trim(),
        employerId: partner ? Number(f.employerId) : null,
        employerOther: partner ? '' : f.employerOther,
        salaryDeduction: partner && f.salaryDeduction,
        passcode: pass1,
        terms: { version: terms.version, sha256: terms.sha256, signature, read },
      },
    });
    session.token = r.token;
    session.phone = tenDigits(f.phone);
    go('photos');
  });

  const partner = f.employerId && f.employerId !== 'other';
  const employerName = partner ? employers.find((e) => String(e.id) === String(f.employerId))?.name : f.employerOther;
  const total = steps.length - 2; // the photos and done screens aren't counted
  const progress = Math.min(idx, total) / total;

  return (
    <div className="signup">
      {step !== 'done' && (
        <header className="signup-head">
          <button className="icon-btn" onClick={back} aria-label="Back" disabled={step === 'photos'} style={step === 'photos' ? { visibility: 'hidden' } : undefined}><Icon name="back" /></button>
          <div className="signup-progress" aria-hidden="true"><span style={{ width: `${Math.max(progress, 0.06) * 100}%` }} /></div>
          <span className="muted small">{Math.min(idx + 1, total)}/{total}</span>
        </header>
      )}

      <div className={'signup-step ' + dir} key={step + (step === 'passcode' ? (pass1.length === 4 ? '2' : '1') : '')}>
        {step === 'phone' && (
          <form onSubmit={(e) => { e.preventDefault(); next.phone(); }}>
            <h1>What's your number?</h1>
            <p className="muted">{codes ? "We'll text you a code to check it's you." : "You'll use it to log in."}</p>
            <div className="phone-input big"><span>+1</span>
              <input inputMode="tel" autoFocus autoComplete="tel-national" placeholder="473 000 0000" value={f.phone}
                onChange={(e) => setF((v) => ({ ...v, phone: e.target.value.replace(/[^\d ]/g, '') }))} />
            </div>
            {error && <p className="error">{error}</p>}
            <button className="btn-primary" disabled={busy}>{busy ? <Spinner /> : 'Continue'}</button>
          </form>
        )}

        {step === 'code' && (
          <form onSubmit={(e) => { e.preventDefault(); next.code(); }}>
            <h1>Enter the code</h1>
            <p className="muted">{sentBy?.channel === 'email' ? <>We emailed a 6-digit code to <b>{sentBy.email}</b>. Check your spam folder if it's not there.</>
              : sentBy ? `We sent a 6-digit code to +1 ${prettyPhone(f.phone)}.` : `Get a 6-digit code to check +1 ${prettyPhone(f.phone)} is yours.`}</p>
            <div className="phone-input big code-input">
              <input inputMode="numeric" autoFocus autoComplete="one-time-code" maxLength={6} placeholder="••••••"
                value={f.code} onChange={(e) => setF((v) => ({ ...v, code: digits(e.target.value).slice(0, 6) }))} aria-label="6-digit code" />
            </div>
            {demoCode && <p className="demo-note">Demo mode: your code is <b>{demoCode}</b></p>}
            {error && <p className="error">{error}</p>}
            <button className="btn-primary" disabled={busy || f.code.length !== 6}>{busy ? <Spinner /> : 'Verify'}</button>
            <button type="button" className="link center-block" disabled={resendIn > 0 || busy} onClick={() => sendCode(f.phone, sentBy?.channel === 'email' ? sentBy.email : '')}>
              {resendIn > 0 ? `Send a new code in ${resendIn}s` : sentBy ? 'Send a new code' : 'Try texting again'}
            </button>
            {!emailMode ? (
              <button type="button" className="link center-block" onClick={() => { setEmailMode(true); setCodeEmail(codeEmail || f.email); }}>
                {sentBy?.channel === 'email' ? 'Use a different email' : 'Get the code by email instead'}
              </button>
            ) : (
              <div className="email-code">
                <label className="field-label" htmlFor="code-email">Email the code to</label>
                <div className="email-code-row">
                  <input id="code-email" className="input" type="email" autoComplete="email" placeholder="you@example.com" value={codeEmail}
                    onChange={(e) => setCodeEmail(e.target.value)} />
                  <button type="button" className="btn-pill" disabled={busy || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(codeEmail.trim())}
                    onClick={() => sendCode(f.phone, codeEmail.trim())}>{busy ? <Spinner /> : 'Send'}</button>
                </div>
              </div>
            )}
          </form>
        )}

        {step === 'about' && (
          <form onSubmit={(e) => { e.preventDefault(); next.about(); }}>
            <h1>About you</h1>
            <p className="muted">Use the name on your ID.</p>
            <div className="field-row">
              <Field label="First name"><input className="input" autoComplete="given-name" value={f.firstName} onChange={set('firstName')} autoFocus /></Field>
              <Field label="Last name"><input className="input" autoComplete="family-name" value={f.lastName} onChange={set('lastName')} /></Field>
            </div>
            <Field label="Email" hint="Optional. For receipts and statements.">
              <input className="input" type="email" autoComplete="email" value={f.email} onChange={set('email')} placeholder="you@example.com" />
            </Field>
            <Field label="Date of birth" hint="You must be 18 or older.">
              <input className="input" type="date" autoComplete="bday" value={f.dob} onChange={set('dob')} max={new Date().toISOString().slice(0, 10)} />
            </Field>
            <Field label="Parish">
              <select className="input" value={f.parish} onChange={set('parish')}>
                <option value="">Choose…</option>
                {PARISHES.map((p) => <option key={p}>{p}</option>)}
              </select>
            </Field>
            {error && <p className="error">{error}</p>}
            <button className="btn-primary">Continue</button>
          </form>
        )}

        {step === 'id' && (
          <form onSubmit={(e) => { e.preventDefault(); next.id(); }}>
            <h1>Your ID</h1>
            <p className="muted">We use this to confirm who you are. It's never shown in full.</p>
            <div className="choice-grid" role="radiogroup" aria-label="ID type">
              {ID_TYPES.map(([k, label]) => (
                <button type="button" key={k} role="radio" aria-checked={f.idType === k}
                  className={'choice' + (f.idType === k ? ' on' : '')} onClick={() => setF((v) => ({ ...v, idType: k }))}>
                  <span className="choice-dot" />{label}
                </button>
              ))}
            </div>
            <Field label="ID number">
              <input className="input mono" autoCapitalize="characters" value={f.idNumber}
                onChange={(e) => setF((v) => ({ ...v, idNumber: e.target.value.toUpperCase() }))} autoFocus />
            </Field>
            {error && <p className="error">{error}</p>}
            <button className="btn-primary">Continue</button>
          </form>
        )}

        {step === 'work' && (
          <form onSubmit={(e) => { e.preventDefault(); next.work(); }}>
            <h1>Work and income</h1>
            <p className="muted">This helps us set a spending limit that's right for you.</p>
            <Field label="Where do you work?">
              <select className="input" value={f.employerId} onChange={set('employerId')}>
                <option value="">Choose…</option>
                {employers.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
                <option value="other">Somewhere else</option>
              </select>
            </Field>
            {f.employerId === 'other' && (
              <Field label="Employer name"><input className="input" value={f.employerOther} onChange={set('employerOther')} autoFocus /></Field>
            )}
            <Field label="Monthly income (after tax)">
              <div className="phone-input"><span>EC$</span>
                <input inputMode="decimal" value={f.monthlyIncome} placeholder="0"
                  onChange={(e) => setF((v) => ({ ...v, monthlyIncome: e.target.value.replace(/[^\d.]/g, '') }))} />
              </div>
            </Field>
            {partner && (
              <label className="toggle-row">
                <span>
                  <b>Pay from my salary</b>
                  <small>Your employer takes each payment from your pay on payday, so you never miss one.</small>
                </span>
                <input type="checkbox" className="switch" checked={f.salaryDeduction} onChange={set('salaryDeduction')} />
              </label>
            )}
            {error && <p className="error">{error}</p>}
            <button className="btn-primary">Continue</button>
          </form>
        )}

        {step === 'passcode' && (
          <div className="passcode-step">
            <h1>{pass1.length < 4 ? 'Create a passcode' : 'Confirm your passcode'}</h1>
            <p className="muted">{pass1.length < 4 ? "You'll use these 4 digits to log in." : 'Enter it once more.'}</p>
            <PasscodePad value={pass1.length < 4 ? pass1 : pass2} onChange={onPass} error={!!error} />
            <p className={'error center' + (error ? '' : ' invisible')}>{error || '.'}</p>
          </div>
        )}

        {step === 'review' && (
          <div>
            <h1>Check and send</h1>
            <p className="muted">Make sure everything is right.</p>
            <div className="list-card review">
              <button className="row" onClick={() => go('about', 'back')}><div className="row-main"><small>Name</small><b>{f.firstName} {f.lastName}</b></div><Icon name="chevron" size={18} /></button>
              <button className="row" onClick={() => go('phone', 'back')}><div className="row-main"><small>Phone</small><b>+1 {prettyPhone(f.phone)}</b></div><Icon name="chevron" size={18} /></button>
              <button className="row" onClick={() => go('about', 'back')}><div className="row-main"><small>Born · Parish</small><b>{f.dob} · {f.parish}</b></div><Icon name="chevron" size={18} /></button>
              <button className="row" onClick={() => go('id', 'back')}><div className="row-main"><small>ID</small><b>{ID_TYPES.find(([k]) => k === f.idType)[1]} •••• {f.idNumber.slice(-4)}</b></div><Icon name="chevron" size={18} /></button>
              <button className="row" onClick={() => go('work', 'back')}><div className="row-main"><small>Work · Income</small><b>{employerName} · {money(Math.round(Number(f.monthlyIncome) * 100), { whole: true })}/month</b></div><Icon name="chevron" size={18} /></button>
              {partner && <div className="row"><div className="row-main"><small>Payments</small><b>{f.salaryDeduction ? 'From my salary' : 'From my bank account'}</b></div></div>}
            </div>
            <button className="btn-primary" onClick={() => go('terms')}>Continue</button>
          </div>
        )}

        {step === 'terms' && (
          terms ? (
            <div className="terms-step">
              <p className="terms-note"><Icon name="doc" size={18} /> Last step: read and sign the account terms. Your account is created once you sign.</p>
              <SignDocument doc={terms} expectedName={`${f.firstName.trim()} ${f.lastName.trim()}`}
                submitLabel="Sign and create my account" error={error} onType={() => setError('')} onSign={submit} />
            </div>
          ) : <div className="center pad"><Spinner /></div>
        )}

        {step === 'photos' && <IdPhotos onDone={() => go('done')} onSkip={() => go('done')} />}

        {step === 'done' && (
          <div className="signup-done">
            <span className="done-icon"><Icon name="check" size={40} stroke={2.6} /></span>
            <h1>Application sent</h1>
            <p className="muted">Thanks, {f.firstName}. Once we've checked your ID we'll text you at +1 {prettyPhone(f.phone)}, usually within one business day.</p>
            <button className="btn-primary" onClick={() => nav('/', { replace: true })}>Go to the app</button>
            <div className="done-brand"><Wordmark size={18} /></div>
          </div>
        )}
      </div>
    </div>
  );
}
