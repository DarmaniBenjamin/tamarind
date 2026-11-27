// Changing the 4-digit passcode: from Account, or straight after login when staff reset it.
import { useState } from 'react';
import { api } from '../api.js';
import { Icon, Spinner, Wordmark } from '../ui.jsx';
import { useMe } from './Locked.jsx';

const digits = (v) => v.replace(/\D/g, '').slice(0, 4);
const weak = (p) => /^(\d)\1{3}$/.test(p) || ['1234', '4321', '0123', '9876'].includes(p);

export function PasscodeForm({ forced = false, onDone }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (weak(next)) return setError('That passcode is too easy to guess. Try another.');
    if (next !== again) return setError("The new passcodes don't match");
    setBusy(true);
    try {
      await api('/me/passcode', { method: 'POST', body: { current, next } });
      onDone();
    } catch (err) { setError(err.message); }
    setBusy(false);
  };

  const field = (label, value, set, auto) => (
    <label className="field"><span className="field-label">{label}</span>
      <input className="input mono pin-input" type="password" inputMode="numeric" autoComplete={auto} maxLength={4}
        value={value} onChange={(e) => { setError(''); set(digits(e.target.value)); }} />
    </label>
  );

  return (
    <form className="partner-form passcode-form" onSubmit={submit}>
      {field(forced ? 'Temporary passcode (the one you just used)' : 'Current passcode', current, setCurrent, 'current-password')}
      {field('New passcode', next, setNext, 'new-password')}
      {field('New passcode again', again, setAgain, 'new-password')}
      {error && <p className="error">{error}</p>}
      <button className="btn-primary" disabled={busy || current.length !== 4 || next.length !== 4 || again.length !== 4}>
        {busy ? <Spinner /> : 'Save new passcode'}</button>
    </form>
  );
}

// After staff reset the passcode, the app is blocked until the customer chooses their own.
export function PasscodeGate() {
  const me = useMe();
  const [done, setDone] = useState(false);
  if (!me?.mustChangePasscode || done) return null;
  return (
    <div className="passcode-gate">
      <div className="passcode-gate-inner">
        <Wordmark size={28} />
        <span className="row-icon big-lock"><Icon name="lock" size={26} /></span>
        <h1>Choose a new passcode</h1>
        <p className="muted">Your passcode was reset. Pick a new 4-digit passcode that only you know.</p>
        <PasscodeForm forced onDone={() => setDone(true)} />
      </div>
    </div>
  );
}
