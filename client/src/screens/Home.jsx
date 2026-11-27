import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, money } from '../api.js';
import { Avatar, Icon, Skeleton, TopBar, Wordmark } from '../ui.jsx';

export default function Home() {
  const nav = useNavigate();
  const [me, setMe] = useState(null);
  const [stores, setStores] = useState([]);
  const [search, setSearch] = useState('');

  useEffect(() => {
    api('/me').then(setMe).catch(() => {});
    api('/merchants').then(setStores).catch(() => {});
  }, []);

  const month = new Date().toLocaleDateString('en-US', { month: 'long' });
  const late = me?.lateCount > 0;

  return (
    <>
      <div className="hero-bg" />
      <TopBar title={<Wordmark />}>
        <button className="icon-btn" aria-label="Notifications"><Icon name="bell" /></button>
        <button className="icon-btn" aria-label="Settings" onClick={() => nav('/account')}><Icon name="gear" /></button>
      </TopBar>

      <div className="hero-scroll">
        {!me ? (
          <><Skeleton h={150} /><Skeleton h={150} /></>
        ) : (
          <>
            <Link to="/shop" className="hero-card">
              <div className="hero-label"><Icon name="bolt" size={16} /> Your purchasing power</div>
              <div className="hero-amount">{money(me.power, { whole: true })}</div>
              <span className={'chip ' + (late ? 'chip-red' : 'chip-violet')}>
                {late ? 'Paused' : `of ${money(me.limit, { whole: true })} limit`}
              </span>
            </Link>
            <Link to="/manage" className="hero-card">
              <div className="hero-label">{late ? 'Overdue' : `Due in ${month}`}</div>
              <div className="hero-amount">{money(me.dueThisMonth, { whole: true })} <Icon name="chevron" size={20} /></div>
              <span className={'chip ' + (late ? 'chip-red' : 'chip-green')}>
                {late ? 'Pay now to unlock card' : <><Icon name="check" size={13} stroke={2.5} /> On track</>}
              </span>
            </Link>
          </>
        )}
      </div>

      <form className="search" onSubmit={(e) => { e.preventDefault(); nav(`/shop?q=${encodeURIComponent(search)}`); }}>
        <Icon name="search" size={20} />
        <input placeholder="Search stores and items" value={search} onChange={(e) => setSearch(e.target.value)} />
      </form>

      <section className="panel">
        <div className="section-head">
          <h3><Icon name="clock" size={18} /> Pay in 4 at partner stores</h3>
          <Link to="/shop" className="see-all">See all</Link>
        </div>
        <div className="store-grid">
          {stores.slice(0, 6).map((s) => (
            <Link key={s.id} to={`/shop?store=${s.id}`} className="store-tile">
              <div className="store-tile-top"><Avatar name={s.name} color={s.color} size={34} /><b>{s.name}</b></div>
              <span>{s.offer}</span>
            </Link>
          ))}
          {!stores.length && [1, 2, 3, 4].map((i) => <Skeleton key={i} h={78} />)}
        </div>

        <Link to="/card" className="promo">
          <div>
            <span className="chip chip-violet"><Icon name="tag" size={13} /> Tamarind Card</span>
            <p>Split purchases at any partner store, in person or online.</p>
          </div>
          <div className="mini-card"><Wordmark size={13} /></div>
        </Link>
      </section>
    </>
  );
}
