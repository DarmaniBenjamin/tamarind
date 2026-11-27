// Cardholder agreement: read to the end, tick, type your full name, then the card is issued.
import { useEffect, useRef, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { api, session } from '../api.js';
import { Icon, Spinner } from '../ui.jsx';
import { useMe, isVerified } from './Locked.jsx';

export default function Agreement() {
  const nav = useNavigate();
  const me = useMe();
  const [doc, setDoc] = useState(null);
  const [readAll, setReadAll] = useState(false);
  const [agree, setAgree] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const endRef = useRef(null);

  useEffect(() => { api('/agreement').then(setDoc).catch((e) => setError(e.message)); }, []);

  // "Read" means the end of the text has scrolled into view.
  useEffect(() => {
    if (!doc || !endRef.current) return undefined;
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) setReadAll(true); }, { threshold: 1 });
    io.observe(endRef.current);
    return () => io.disconnect();
  }, [doc]);

  if (!session.token) return <Navigate to="/login" replace />;
  if (me && !isVerified(me)) return <Navigate to="/" replace />;
  if (me?.hasCard && !done) return <Navigate to="/card" replace />;

  const accept = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api('/agreement/accept', { method: 'POST', body: { version: doc.version, sha256: doc.sha256, signature: name, read: readAll } });
      setDone(true);
      setTimeout(() => nav('/card', { replace: true }), 1400);
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  };

  if (done) {
    return (
      <div className="signup"><div className="signup-step fwd"><div className="signup-done">
        <span className="done-icon"><Icon name="check" size={40} stroke={2.6} /></span>
        <h1>Agreement signed</h1>
        <p className="muted">Your Tamarind Card is ready. A copy of the agreement is kept on your account.</p>
      </div></div></div>
    );
  }

  return (
    <div className="signup agreement-page">
      <header className="signup-head">
        <button className="icon-btn" onClick={() => nav(-1)} aria-label="Back"><Icon name="back" /></button>
        <span className="muted small">Cardholder agreement</span>
      </header>

      {!doc ? <div className="center pad"><Spinner /></div> : (
        <div className="signup-step fwd">
          <h1>{doc.title}</h1>
          <p className="muted small">Version {doc.version}</p>

          <div className="agreement-text" tabIndex={0} aria-label="Agreement text">
            <p className="agreement-intro">{doc.intro}</p>
            {doc.sections.map((s) => (
              <section key={s.heading}>
                <h3>{s.heading}</h3>
                {s.body.map((p, i) => <p key={i}>{p}</p>)}
              </section>
            ))}
            <p className="agreement-end" ref={endRef}>End of agreement.</p>
          </div>
          {!readAll && <p className="muted small center scroll-hint"><Icon name="chevron" size={14} style={{ transform: 'rotate(90deg)' }} /> Scroll to the end to continue</p>}

          <form className={'agreement-sign' + (readAll ? ' open' : '')} onSubmit={accept}>
            <label className="agree">
              <input type="checkbox" checked={agree} disabled={!readAll} onChange={(e) => setAgree(e.target.checked)} />
              <span>I have read and understood this agreement and I agree to its terms, including repaying everything I spend with my card.</span>
            </label>
            <label className="field">
              <span className="field-label">Type your full name to sign{me ? ` (${me.name})` : ''}</span>
              <input className="input signature" value={name} onChange={(e) => { setName(e.target.value); setError(""); }} disabled={!readAll}
                autoComplete="name" placeholder="Full name" />
            </label>
            {error && <p className="error">{error}</p>}
            <button className="btn-primary" disabled={!readAll || !agree || name.trim().length < 3 || busy}>
              {busy ? <Spinner /> : 'Sign and get my card'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
