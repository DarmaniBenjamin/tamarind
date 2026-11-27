// Shared pieces for legal documents: reading and signing one, and viewing a signed copy.
import { useEffect, useRef, useState } from 'react';
import { Icon, Spinner } from '../ui.jsx';

// The document text. onEnd fires once the last line has been scrolled into view.
export function DocText({ doc, onEnd, className = '' }) {
  const endRef = useRef(null);
  useEffect(() => {
    if (!onEnd || !endRef.current) return undefined;
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) onEnd(); }, { threshold: 1 });
    io.observe(endRef.current);
    return () => io.disconnect();
  }, [doc]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className={'agreement-text ' + className} tabIndex={0} aria-label="Document text">
      <p className="agreement-intro">{doc.intro}</p>
      {doc.sections.map((s) => (
        <section key={s.heading}>
          <h3>{s.heading}</h3>
          {s.body.map((p, i) => <p key={i}>{p}</p>)}
        </section>
      ))}
      <p className="agreement-end" ref={endRef}>End of document.</p>
    </div>
  );
}

// Read to the end, tick the box, type your full name, sign.
export function SignDocument({ doc, expectedName, onSign, submitLabel, error, onType }) {
  const [readAll, setReadAll] = useState(false);
  const [agree, setAgree] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try { await onSign({ signature: name, read: readAll }); } finally { setBusy(false); }
  };

  return (
    <>
      <h1>{doc.title}</h1>
      <p className="muted small">Version {doc.version}</p>
      <DocText doc={doc} onEnd={() => setReadAll(true)} />
      {!readAll && <p className="muted small center scroll-hint"><Icon name="chevron" size={14} style={{ transform: 'rotate(90deg)' }} /> Scroll to the end to continue</p>}
      <form className={'agreement-sign' + (readAll ? ' open' : '')} onSubmit={submit}>
        <label className="agree">
          <input type="checkbox" checked={agree} disabled={!readAll} onChange={(e) => setAgree(e.target.checked)} />
          <span>I have read and understood this document and I agree to its terms.</span>
        </label>
        <label className="field">
          <span className="field-label">Type your full name to sign{expectedName ? ` (${expectedName})` : ''}</span>
          <input className="input signature" value={name} disabled={!readAll} autoComplete="name" placeholder="Full name"
            onChange={(e) => { setName(e.target.value); if (onType) onType(); }} />
        </label>
        {error && <p className="error">{error}</p>}
        <button className="btn-primary" disabled={!readAll || !agree || name.trim().length < 3 || busy}>
          {busy ? <Spinner /> : submitLabel}
        </button>
      </form>
    </>
  );
}

const when = (d) => new Date(d).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });

// A signed copy: the text, then who signed it, when and from where.
export function SignedDocView({ data, onDownload, downloading }) {
  return (
    <div className="signed-doc">
      {data.doc ? <DocText doc={data.doc} className="signed-text" /> : <p className="error">The text for this version is not on file.</p>}
      <div className="sig-record">
        <b><Icon name="check" size={16} stroke={2.6} /> Signed electronically</b>
        <dl>
          <dt>Signed by</dt><dd className="sig-name">{data.signature}</dd>
          <dt>Date</dt><dd>{when(data.accepted_at)}</dd>
          {data.ip !== undefined && <><dt>IP address</dt><dd>{data.ip && data.ip !== 'seed' ? data.ip : 'Not recorded'}</dd></>}
          {data.user_agent !== undefined && <><dt>Device</dt><dd>{data.user_agent || 'Not recorded'}</dd></>}
          <dt>Version</dt><dd>{data.version}</dd>
          <dt>Fingerprint</dt><dd className="mono">{data.sha256}</dd>
        </dl>
        {!data.verified && <p className="error">The stored text doesn't match its fingerprint.</p>}
      </div>
      {onDownload && (
        <button className="btn-primary" onClick={onDownload} disabled={downloading}>
          {downloading ? <Spinner /> : <><Icon name="download" size={18} /> Download PDF</>}
        </button>
      )}
    </div>
  );
}

// Download a PDF that needs a login token (a plain link can't send the token).
export async function downloadPdf(url, token) {
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error('Could not download the PDF');
  const blob = await res.blob();
  const name = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '')?.[1] || 'agreement.pdf';
  const href = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = href;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}
