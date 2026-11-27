import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, money, shortDate } from '../api.js';
import { Avatar, CountUp, Icon, Sheet, Skeleton, Toast, TopBar, Wordmark } from '../ui.jsx';
import { useLive } from '../live.js';
import { LockedScreen, isVerified } from './Locked.jsx';

// Shown instead of the money cards while an application is waiting or was declined.
function ApplicationStatus({ me }) {
  if (me.status === 'closed') {
    return (
      <div className="status-card">
        <span className="status-icon bad"><Icon name="x" size={22} stroke={2.4} /></span>
        <h2>We couldn't approve your application</h2>
        <p className="muted">This can change as your situation changes. Contact us if you think something is wrong.</p>
      </div>
    );
  }
  const photosDone = me.idPhotos?.includes('id_front') && me.idPhotos?.includes('selfie') && !me.idReviewNote;
  return (
    <div className="status-card">
      <span className="status-icon"><Icon name={photosDone ? 'clock' : 'card'} size={22} stroke={2.2} /></span>
      <h2>{photosDone ? "We're checking your ID" : 'Verify your ID to finish'}</h2>
      <p className="muted">
        {me.idReviewNote ? me.idReviewNote
          : photosDone ? "Usually within one business day. This page updates as soon as you're approved."
            : 'Add a photo of your ID and a selfie. We need them before you can use your card.'}
      </p>
      <ol className="status-steps">
        <li className="done"><span><Icon name="check" size={14} stroke={3} /></span>Application sent{me.appliedAt ? ` · ${shortDate(me.appliedAt)}` : ''}</li>
        <li className={photosDone ? 'done' : 'now'}><span>{photosDone && <Icon name="check" size={14} stroke={3} />}</span>ID photos {photosDone ? 'received' : 'needed'}</li>
        <li className={photosDone ? 'now' : ''}><span />ID check</li>
        <li><span />Card ready to use</li>
      </ol>
      {!photosDone && <Link to="/verify" className="btn-primary status-btn">{me.idReviewNote ? 'Take new photos' : 'Verify my ID'}</Link>}
    </div>
  );
}

export default function Home() {
  const nav = useNavigate();
  const [me, setMe] = useState(null);
  const [stores, setStores] = useState([]);
  const [search, setSearch] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [open, setOpen] = useState(null);
  const [toast, setToast] = useState('');

  const loadMe = () => api('/me').then(setMe).catch(() => {});
  useEffect(() => {
    loadMe();
    api('/merchants').then(setStores).catch(() => {});
  }, []);

  // Live: refresh when anything changes on this account, and celebrate an approval.
  useLive((e) => {
    loadMe();
    const msg = { customer_approved: "You're verified! Sign the agreement to get your card.", id_verified: "Your ID is verified. You're all set!", id_photos_requested: 'We need new ID photos from you.', limit_changed: 'Your spending limit was updated.' }[e.action];
    if (msg) { setToast(msg); setTimeout(() => setToast(''), 3500); }
  });

  const month = new Date().toLocaleDateString('en-US', { month: 'long' });
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const late = me?.lateCount > 0;

  // Search filters the partner stores right here on Home.
  const matches = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? stores.filter((s) => (s.name + ' ' + s.category).toLowerCase().includes(q)) : stores;
  }, [stores, search]);
  const shown = search || showAll ? matches : matches.slice(0, 6);

  return (
    <>
      <div className="hero-bg" />
      <TopBar title={<>
        <span className="only-mobile"><Wordmark /></span>
        <h1 className="only-desktop">{greeting}{me ? `, ${me.firstName}` : ''}</h1>
      </>}>
        <button className="icon-btn" aria-label="Notifications"><Icon name="bell" /></button>
        <button className="icon-btn" aria-label="Settings" onClick={() => nav('/account')}><Icon name="gear" /></button>
      </TopBar>

      {me && (me.status === 'pending' || me.status === 'closed') ? (
        <div className="pad">
          <ApplicationStatus me={me} />
        </div>
      ) : (
      <>
      {me && !isVerified(me) && <div className="home-locked"><LockedScreen me={me} what="your card" /></div>}
      {me && isVerified(me) && me.status === 'approved' && !me.hasCard && (
        <Link to="/agreement" className="activate-banner">
          <span className="status-icon"><Icon name="card" size={20} /></span>
          <span><b>Your card is ready</b><small>Read and sign the agreement to get it</small></span>
          <Icon name="chevron" size={18} />
        </Link>
      )}
      <div className="hero-scroll">
        {!me ? (
          <><Skeleton h={150} /><Skeleton h={150} /></>
        ) : (
          <>
            {me.power !== null && <Link to="/card" className="hero-card">
              <div className="hero-label"><Icon name="bolt" size={16} /> Your purchasing power</div>
              <div className="hero-amount"><CountUp cents={me.power} whole /></div>
              <span className={'chip ' + (late ? 'chip-red' : 'chip-violet')}>
                {late ? 'Paused' : `of ${money(me.limit, { whole: true })} limit`}
              </span>
            </Link>}
            {(me.power !== null || me.dueThisMonth > 0) && <Link to="/manage" className="hero-card">
              <div className="hero-label">{late ? 'Overdue' : `Due in ${month}`}</div>
              <div className="hero-amount"><CountUp cents={me.dueThisMonth} whole /> <Icon name="chevron" size={20} /></div>
              <span className={'chip ' + (late ? 'chip-red' : 'chip-green')}>
                {late ? 'Pay now to unlock card' : <><Icon name="check" size={13} stroke={2.5} /> On track</>}
              </span>
            </Link>}
          </>
        )}
      </div>
      </>
      )}

      <form className="search" onSubmit={(e) => e.preventDefault()}>
        <Icon name="search" size={20} />
        <input placeholder="Search partner stores" value={search} onChange={(e) => setSearch(e.target.value)} />
      </form>

      <section className="panel">
        <div className="section-head">
          <h3><Icon name="clock" size={18} /> Pay in 4 at partner stores</h3>
          {!search && stores.length > 6 && (
            <button className="see-all" onClick={() => setShowAll((v) => !v)}>{showAll ? 'Show less' : 'See all'}</button>
          )}
        </div>
        <div className="store-grid stagger">
          {shown.map((s) => (
            <button key={s.id} className="store-tile" onClick={() => setOpen(s)}>
              <div className="store-tile-top"><Avatar name={s.name} color={s.color} size={34} /><b>{s.name}</b></div>
              <span>{s.offer}</span>
            </button>
          ))}
          {!stores.length && [1, 2, 3, 4].map((i) => <Skeleton key={i} h={78} />)}
        </div>
        {search && !matches.length && <p className="muted center pad">No partner stores match “{search}”.</p>}

        <Link to="/card" className="promo">
          <div>
            <span className="chip chip-violet"><Icon name="tag" size={13} /> Tamarind Card</span>
            <p>Split purchases at any partner store, in person or online.</p>
          </div>
          <div className="mini-card"><Wordmark size={13} /></div>
        </Link>
      </section>

      <Sheet open={!!open} onClose={() => setOpen(null)} title={open?.name}>
        {open && (
          <div className="store-sheet">
            <Avatar name={open.name} color={open.color} size={72} />
            <p className="chip chip-violet">{open.offer}</p>
            <ol className="how">
              <li><b>Shop as normal</b> in store or online.</li>
              <li><b>Pay with your Tamarind Card.</b> We pay the store in full.</li>
              <li><b>25% today,</b> then 3 payments every 2 weeks. No interest.</li>
            </ol>
          </div>
        )}
      </Sheet>
      <Toast msg={toast} />
    </>
  );
}
