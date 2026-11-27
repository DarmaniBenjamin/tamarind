import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Spinner, Wordmark } from '../ui.jsx';
import { adminApi, adminSession } from './adminApi.js';
import { useDemo } from '../api.js';

export default function AdminLogin() {
  const nav = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const demo = useDemo();

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const d = await adminApi('/login', { method: 'POST', body: { email, password } });
      adminSession.token = d.token;
      nav('/admin', { replace: true });
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  };

  return (
    <div className="login admin-login">
      <div className="login-brand"><Wordmark size={36} /><span className="admin-badge">Admin</span></div>
      <form className="login-phone" onSubmit={submit}>
        <label htmlFor="email">Email</label>
        <div className="phone-input">
          <input id="email" type="email" autoComplete="username" autoFocus value={email}
            onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" />
        </div>
        <label htmlFor="password">Password</label>
        <div className="phone-input">
          <input id="password" type="password" autoComplete="current-password" value={password}
            onChange={(e) => setPassword(e.target.value)} />
        </div>
        {error && <p className="error">{error}</p>}
        <button className="btn-primary" disabled={busy || !email || !password}>{busy ? <Spinner /> : 'Log in'}</button>
        {demo && <p className="muted small center">Demo: admin@tamarind.test · admin1234</p>}
      </form>
    </div>
  );
}
