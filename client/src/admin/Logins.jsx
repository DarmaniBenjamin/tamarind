// Logins for a partner portal (the store portal or the employer portal): the list, adding one,
// setting a new password, turning one off, and the details to pass on (shown once).
import { useState } from 'react';
import { Icon, Sheet, Spinner } from '../ui.jsx';
import { adminApi, dateTime } from './adminApi.js';

// Easy to read out or type: no 0/O or 1/l.
export const newPassword = () => {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return Array.from(bytes, (b) => chars[b % chars.length]).join('').replace(/(.{5})/, '$1-');
};

// basePath: '/stores/3' or '/employers/2'. portal: the full portal address. who: 'store' or 'employer'.
export default function Logins({ logins, basePath, portal, who, title, note, empty, placeholder, onChanged, onToast }) {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [adding, setAdding] = useState(null);
  const [resetting, setResetting] = useState(null);
  const [created, setCreated] = useState(null); // login details to pass on, shown once

  const run = async (key, fn, msg) => {
    setBusy(key);
    setError('');
    try {
      await fn();
      await onChanged();
      if (msg) onToast(msg);
      return true;
    } catch (e) {
      setError(e.message);
      return false;
    } finally { setBusy(''); }
  };
  const site = portal.replace(/^https?:\/\//, '');

  return (
    <>
      <h2 className="h2">{title}</h2>
      <p className="muted small logins-note">{note} <a href={portal} target="_blank" rel="noreferrer">{site}</a></p>
      <div className="list-card">
        {logins.length === 0 && <p className="muted">{empty}</p>}
        {logins.map((l) => (
          <div key={l.id} className={'row login-row' + (l.active ? '' : ' dim')}>
            <span className="row-icon"><Icon name="account" /></span>
            <div className="row-main"><b>{l.name}</b><small>{l.email} · {l.last_login_at ? `last in ${dateTime(l.last_login_at)}` : 'never logged in'}{l.active ? '' : ' · turned off'}</small></div>
            <div className="agreement-actions">
              <button className="btn-pill small ghost" onClick={() => { setError(''); setResetting({ ...l, password: newPassword() }); }}>New password</button>
              <button className="btn-pill small ghost" disabled={busy === `l${l.id}`}
                onClick={() => run(`l${l.id}`, () => adminApi(`${basePath}/logins/${l.id}`, { method: 'PUT', body: { active: !l.active } }),
                  l.active ? `${l.name} can no longer log in` : `${l.name} can log in again`)}>
                {busy === `l${l.id}` ? <Spinner /> : l.active ? 'Turn off' : 'Turn on'}
              </button>
            </div>
          </div>
        ))}
      </div>
      {error && !adding && !resetting && <p className="error">{error}</p>}
      <button className="btn-pill ghost add-line" onClick={() => { setError(''); setAdding({ name: '', email: '', password: newPassword() }); }}>
        <Icon name="plus" size={16} /> Add login
      </button>

      <Sheet open={!!adding} onClose={() => setAdding(null)} title={`Add ${who === 'store' ? 'a store' : 'an employer'} login`}>
        {adding && (
          <form className="partner-form" onSubmit={(e) => {
            e.preventDefault();
            const l = adding;
            run('add', () => adminApi(`${basePath}/logins`, { method: 'POST', body: l }))
              .then((ok) => { if (ok) { setAdding(null); setCreated({ ...l }); } });
          }}>
            <label className="field"><span className="field-label">Name</span>
              <input className="input" autoFocus value={adding.name} maxLength={80} onChange={(e) => setAdding({ ...adding, name: e.target.value })} placeholder={placeholder} /></label>
            <label className="field"><span className="field-label">Email (used to log in)</span>
              <input className="input" type="email" value={adding.email} maxLength={120} onChange={(e) => setAdding({ ...adding, email: e.target.value })} /></label>
            <label className="field"><span className="field-label">Password</span>
              <span className="pw-line">
                <input className="input mono" value={adding.password} onChange={(e) => setAdding({ ...adding, password: e.target.value })} minLength={8} />
                <button type="button" className="btn-pill small ghost" onClick={() => setAdding({ ...adding, password: newPassword() })}>New</button>
              </span>
              <span className="field-hint">At least 8 characters. You'll see it once more after saving so you can pass it on.</span></label>
            {error && <p className="error">{error}</p>}
            <button className="btn-primary" disabled={busy === 'add' || adding.name.trim().length < 2 || !adding.email || adding.password.length < 8}>
              {busy === 'add' ? <Spinner /> : 'Add login'}</button>
          </form>
        )}
      </Sheet>

      <Sheet open={!!resetting} onClose={() => setResetting(null)} title={resetting ? `New password for ${resetting.name}` : ''}>
        {resetting && (
          <form className="partner-form" onSubmit={(e) => {
            e.preventDefault();
            const r = resetting;
            run('reset', () => adminApi(`${basePath}/logins/${r.id}`, { method: 'PUT', body: { password: r.password } }))
              .then((ok) => { if (ok) { setResetting(null); setCreated({ name: r.name, email: r.email, password: r.password }); } });
          }}>
            <label className="field"><span className="field-label">New password</span>
              <span className="pw-line">
                <input className="input mono" autoFocus value={resetting.password} onChange={(e) => setResetting({ ...resetting, password: e.target.value })} minLength={8} />
                <button type="button" className="btn-pill small ghost" onClick={() => setResetting({ ...resetting, password: newPassword() })}>New</button>
              </span></label>
            {error && <p className="error">{error}</p>}
            <button className="btn-primary" disabled={busy === 'reset' || resetting.password.length < 8}>{busy === 'reset' ? <Spinner /> : 'Set password'}</button>
          </form>
        )}
      </Sheet>

      <Sheet open={!!created} onClose={() => setCreated(null)} title={`Give these to the ${who}`}>
        {created && (
          <div className="partner-form">
            <p className="muted">Pass these on to {created.name} in person or by phone. The password isn't shown again.</p>
            <div className="list-card creds">
              <div className="row"><div className="row-main"><small>Website</small><b>{site}</b></div></div>
              <div className="row"><div className="row-main"><small>Email</small><b>{created.email}</b></div></div>
              <div className="row"><div className="row-main"><small>Password</small><b className="mono">{created.password}</b></div></div>
            </div>
            <button className="btn-primary" onClick={() => {
              navigator.clipboard?.writeText(`Tamarind ${who} login\nWebsite: ${portal}\nEmail: ${created.email}\nPassword: ${created.password}`).catch(() => {});
              onToast('Copied');
            }}>Copy login details</button>
          </div>
        )}
      </Sheet>
    </>
  );
}
