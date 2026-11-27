import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, money, shortDate } from '../api.js';
import { Avatar, CountUp, Icon, Sheet, Skeleton, TopBar, Wordmark } from '../ui.jsx';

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
  return (
    <div className="status-card">
      <span className="status-icon"><Icon name="clock" size={22} stroke={2.2} /></span>
      <h2>We're reviewing your application</h2>
      <p className="muted">Usually within one business day. We'll text you when it's done.</p>
      <ol className="status-steps">
        <li className="done"><span><Icon name="check" size={14} stroke={3} /></span>Application sent{me.appliedAt ? ` · ${shortDate(me.appliedAt)}` : ''}</li>
        <li className="now"><span />Review in progress</li>
        <li><span />Card ready to use</li>
      </ol>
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

  useEffect(() => {
    api('/me').then(setMe).catch(() => {});
    api('/merchants').then(setStores).catch(() => {});
  }, []);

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
      <div className="hero-scroll">
        {!me ? (
          <><Skeleton h={150} /><Skeleton h={150} /></>
        ) : (
          <>
            <Link to="/card" className="hero-card">
              <div className="hero-label"><Icon name="bolt" size={16} /> Your purchasing power</div>
              <div className="hero-amount"><CountUp cents={me.power} whole /></div>
              <span className={'chip ' + (late ? 'chip-red' : 'chip-violet')}>
                {late ? 'Paused' : `of ${money(me.limit, { whole: true })} limit`}
              </span>
            </Link>
            <Link to="/manage" className="hero-card">
              <div className="hero-label">{late ? 'Overdue' : `Due in ${month}`}</div>
              <div className="hero-amount"><CountUp cents={me.dueThisMonth} whole /> <Icon name="chevron" size={20} /></div>
              <span className={'chip ' + (late ? 'chip-red' : 'chip-green')}>
                {late ? 'Pay now to unlock card' : <><Icon name="check" size={13} stroke={2.5} /> On track</>}
              </span>
            </Link>
          </>
        )}
      </div>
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
    </>
  );
}
