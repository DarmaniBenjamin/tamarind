// Proof of ID: photo of the ID (front, optional back) and a selfie holding it.
// Photos are shrunk on the phone before upload (faster on mobile data, and it drops location data).
import { useEffect, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { api, session, uploadPhoto } from '../api.js';
import { Icon, Spinner } from '../ui.jsx';

const SLOTS = [
  { kind: 'id_front', title: 'Front of your ID', tip: 'All four corners in view, no glare.', capture: 'environment', required: true },
  { kind: 'id_back', title: 'Back of your ID', tip: 'Only if your ID has information on the back.', capture: 'environment', required: false },
  { kind: 'selfie', title: 'Selfie holding your ID', tip: 'Hold the ID next to your face. Good light, no hat or sunglasses.', capture: 'user', required: true },
];

async function shrink(file, max = 1600) {
  let bitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new Error("That photo format isn't supported. Use a JPG or PNG.");
  }
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
}

export function IdPhotos({ onDone, onSkip }) {
  const [have, setHave] = useState([]);       // kinds already on file
  const [note, setNote] = useState(null);     // staff asked for new photos
  const [previews, setPreviews] = useState({}); // kind -> local preview URL
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    api('/me/documents').then((d) => { setHave(d.documents.map((x) => x.kind)); setNote(d.reviewNote); }).catch(() => {});
  }, []);
  useEffect(() => () => Object.values(previews).forEach(URL.revokeObjectURL), []); // eslint-disable-line react-hooks/exhaustive-deps

  const pick = async (kind, file) => {
    if (!file) return;
    setError('');
    setBusy(kind);
    try {
      const blob = await shrink(file);
      await uploadPhoto(kind, blob);
      setPreviews((p) => ({ ...p, [kind]: URL.createObjectURL(blob) }));
      setHave((h) => [...new Set([...h, kind])]);
      setNote(null);
    } catch (e) {
      setError(e.message);
    }
    setBusy('');
  };

  const ready = have.includes('id_front') && have.includes('selfie');

  return (
    <div className="idphotos">
      <h1>Verify your ID</h1>
      <p className="muted">We need to see your ID before you can use Tamarind. Photos are stored securely and kept on file.</p>
      {note && (
        <div className="alert"><Icon name="clock" size={18} /><span><b>Please take new photos.</b> {note}</span></div>
      )}
      <div className="photo-slots">
        {SLOTS.map((s) => {
          const done = have.includes(s.kind) && !note;
          return (
            <label key={s.kind} className={'photo-slot' + (done ? ' done' : '')}>
              <input type="file" accept="image/*" capture={s.capture} hidden disabled={!!busy}
                onChange={(e) => { pick(s.kind, e.target.files[0]); e.target.value = ''; }} />
              <span className="photo-thumb">
                {previews[s.kind] ? <img src={previews[s.kind]} alt="" />
                  : busy === s.kind ? <Spinner />
                    : <Icon name={done ? 'check' : s.kind === 'selfie' ? 'account' : 'card'} size={26} stroke={done ? 2.6 : 1.8} />}
                {busy === s.kind && previews[s.kind] && <span className="photo-busy"><Spinner /></span>}
              </span>
              <span className="photo-text">
                <b>{s.title}{!s.required && <em> · optional</em>}</b>
                <small>{busy === s.kind ? 'Uploading…' : done ? 'Uploaded · tap to retake' : s.tip}</small>
              </span>
              <Icon name="chevron" size={18} />
            </label>
          );
        })}
      </div>
      {error && <p className="error">{error}</p>}
      <button className="btn-primary" disabled={!ready || !!busy} onClick={onDone}>Continue</button>
      {onSkip && !ready && <button className="link center-block" onClick={onSkip}>I'll do this later</button>}
    </div>
  );
}

// Stand-alone page (from the Home screen prompt).
export default function VerifyPage() {
  const nav = useNavigate();
  if (!session.token) return <Navigate to="/login" replace />;
  return (
    <div className="signup">
      <header className="signup-head">
        <button className="icon-btn" onClick={() => nav('/')} aria-label="Back"><Icon name="back" /></button>
      </header>
      <div className="signup-step fwd">
        <IdPhotos onDone={() => nav('/', { replace: true })} />
      </div>
    </div>
  );
}
