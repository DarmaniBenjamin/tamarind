// Signing screens: the Cardholder Agreement (before the card is issued) and the
// Account Terms (for existing customers whenever the terms change).
import { useEffect, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { api, session } from '../api.js';
import { Icon, Spinner } from '../ui.jsx';
import { useMe, isVerified } from './Locked.jsx';
import { SignDocument } from './SignDoc.jsx';

function SignPage({ kind, me, doneTitle, doneText, submitLabel, then }) {
  const nav = useNavigate();
  const [doc, setDoc] = useState(null);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  useEffect(() => { api(`/agreement?kind=${kind}`).then(setDoc).catch((e) => setError(e.message)); }, [kind]);

  const sign = async ({ signature, read }) => {
    setError('');
    try {
      await api('/agreement/accept', { method: 'POST', body: { kind, version: doc.version, sha256: doc.sha256, signature, read } });
      setDone(true);
      setTimeout(() => nav(then, { replace: true }), 1400);
    } catch (err) {
      setError(err.message);
    }
  };

  if (done) {
    return (
      <div className="signup"><div className="signup-step fwd"><div className="signup-done">
        <span className="done-icon"><Icon name="check" size={40} stroke={2.6} /></span>
        <h1>{doneTitle}</h1>
        <p className="muted">{doneText}</p>
      </div></div></div>
    );
  }

  return (
    <div className="signup agreement-page">
      <header className="signup-head">
        {kind === 'card' && <button className="icon-btn" onClick={() => nav(-1)} aria-label="Back"><Icon name="back" /></button>}
        <span className="muted small">{kind === 'card' ? 'Cardholder agreement' : 'Updated terms'}</span>
      </header>
      {!doc ? <div className="center pad">{error ? <p className="error">{error}</p> : <Spinner />}</div> : (
        <div className="signup-step fwd">
          {kind === 'account' && (
            <p className="terms-note"><Icon name="doc" size={18} /> Please read and sign the current terms to keep using Tamarind.</p>
          )}
          <SignDocument doc={doc} expectedName={me?.name} submitLabel={submitLabel} error={error}
            onType={() => setError('')} onSign={sign} />
        </div>
      )}
    </div>
  );
}

// Cardholder Agreement: read, sign, then the card is issued.
export default function Agreement() {
  const me = useMe();
  const [justSigned, setJustSigned] = useState(false);
  if (!session.token) return <Navigate to="/login" replace />;
  if (me && !isVerified(me)) return <Navigate to="/" replace />;
  if (me?.hasCard && !justSigned) return <Navigate to="/card" replace />;
  return (
    <div onSubmitCapture={() => setJustSigned(true)}>
      <SignPage kind="card" me={me} then="/card" submitLabel="Sign and get my card"
        doneTitle="Agreement signed" doneText="Your Tamarind Card is ready. A copy of the agreement is kept on your account." />
    </div>
  );
}

// Account Terms for existing customers (shown when the terms change).
export function TermsPage() {
  const me = useMe();
  if (!session.token) return <Navigate to="/login" replace />;
  if (me?.termsSigned) return <Navigate to="/" replace />;
  return (
    <SignPage kind="account" me={me} then="/" submitLabel="Sign and continue"
      doneTitle="Thanks for signing" doneText="A copy of the terms is kept on your account under Agreements." />
  );
}

// Sends customers to sign the Account Terms if the current version isn't signed yet.
export function TermsGate() {
  const me = useMe();
  if (me && me.termsSigned === false) return <Navigate to="/terms" replace />;
  return null;
}
