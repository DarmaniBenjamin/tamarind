// Shared pieces for accounts that aren't verified yet, or don't have their card yet.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useLive } from '../live.js';
import { Icon, Wordmark } from '../ui.jsx';

// The signed-in customer, kept fresh by live updates.
export function useMe() {
  const [me, setMe] = useState(null);
  const load = () => api('/me').then(setMe).catch(() => {});
  useEffect(() => { load(); }, []);
  useLive(load);
  return me;
}

// Verified = ID checked and approved by staff (a frozen account is still verified).
export const isVerified = (me) => me && (me.status === 'approved' || me.status === 'frozen');

export const photosDone = (me) =>
  me?.idPhotos?.includes('id_front') && me?.idPhotos?.includes('selfie') && !me?.idReviewNote;

// Shown in place of Card and Manage until the ID is verified.
export function LockedScreen({ me, what }) {
  if (me.status === 'closed') {
    return (
      <div className="pad"><div className="locked">
        <span className="locked-icon bad"><Icon name="x" size={26} stroke={2.4} /></span>
        <h2>Not available</h2>
        <p className="muted">We couldn't approve your application, so {what} isn't available.</p>
      </div></div>
    );
  }
  const waiting = photosDone(me);
  return (
    <div className="pad"><div className="locked">
      <span className="locked-icon"><Icon name="lock" size={26} stroke={2} /></span>
      <h2>{waiting ? "We're checking your ID" : `Verify your ID to unlock ${what}`}</h2>
      <p className="muted">
        {waiting
          ? `You'll get access to ${what} as soon as your ID is approved. This screen updates by itself.`
          : me.idReviewNote || `Add a photo of your ID and a selfie. Your card, purchasing power and payments unlock once we've verified you.`}
      </p>
      {!waiting && <Link to="/verify" className="btn-primary locked-btn">{me.idReviewNote ? 'Take new photos' : 'Verify my ID'}</Link>}
    </div></div>
  );
}

// Approved, but the agreement isn't signed yet, so there's no card.
export function ActivateCard() {
  return (
    <div className="activate">
      <div className="tcard placeholder ready">
        <div className="tcard-top"><Wordmark size={22} /><span className="chip chip-green"><Icon name="check" size={13} stroke={2.6} /> Approved</span></div>
        <p>Your card is ready. Read and sign the cardholder agreement to get it.</p>
      </div>
      <Link to="/agreement" className="btn-primary locked-btn">Read agreement and get my card</Link>
    </div>
  );
}
