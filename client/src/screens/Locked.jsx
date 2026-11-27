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

// Verified = staff checked the ID photos and the account is approved (a frozen account is still verified).
// Accounts approved before ID checks existed are not verified until they upload their ID.
export const isVerified = (me) => !!me?.idVerified;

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
          : me.idReviewNote || `Add a photo of your ID and a selfie. Your card and purchasing power unlock once we've verified you.`}
      </p>
      {!waiting && <Link to="/verify" className="btn-primary locked-btn">{me.idReviewNote ? 'Take new photos' : 'Verify my ID'}</Link>}
    </div></div>
  );
}

// Slim reminder for approved customers who still have to verify (they can keep paying what they owe).
export function VerifyBanner({ me }) {
  const waiting = photosDone(me);
  const inner = (
    <>
      <span className="status-icon"><Icon name={waiting ? 'clock' : 'lock'} size={20} /></span>
      <span><b>{waiting ? "We're checking your ID" : 'Verify your ID'}</b>
        <small>{waiting ? 'Your card unlocks as soon as it is approved' : me.idReviewNote || 'Your card and purchasing power are locked until you do'}</small></span>
    </>
  );
  return waiting
    ? <div className="activate-banner verify-banner">{inner}</div>
    : <Link to="/verify" className="activate-banner verify-banner">{inner}<Icon name="chevron" size={18} /></Link>;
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
