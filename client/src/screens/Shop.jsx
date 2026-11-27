import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { Avatar, Icon, Sheet, TopBar } from '../ui.jsx';

const CATS = [
  ['All', 'store'], ['Electronics', 'tv'], ['Phones', 'phone'], ['Apparel', 'shirt'],
  ['Groceries', 'cart'], ['Home', 'sofa'], ['Health', 'heart'], ['Fitness', 'dumbbell'],
];

export default function Shop() {
  const [params] = useSearchParams();
  const [stores, setStores] = useState([]);
  const [q, setQ] = useState(params.get('q') || '');
  const [cat, setCat] = useState('All');
  const [open, setOpen] = useState(null);

  useEffect(() => {
    api('/merchants').then((list) => {
      setStores(list);
      const id = Number(params.get('store'));
      if (id) setOpen(list.find((s) => s.id === id) || null);
    }).catch(() => {});
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const shown = useMemo(() => stores.filter((s) =>
    (cat === 'All' || s.category === cat) &&
    (!q || (s.name + ' ' + s.category).toLowerCase().includes(q.toLowerCase()))
  ), [stores, q, cat]);

  return (
    <>
      <div className="hero-bg short" />
      <TopBar title="Shop" />
      <div className="search">
        <Icon name="search" size={20} />
        <input placeholder="Search stores and items" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>

      <div className="cat-row">
        {CATS.map(([name, icon]) => (
          <button key={name} className={'cat' + (cat === name ? ' active' : '')} onClick={() => setCat(name)}>
            <Icon name={icon} size={24} stroke={1.6} />
            <span>{name}</span>
          </button>
        ))}
      </div>

      <section className="panel">
        <div className="pill-row">
          <span className="pill">Interest-free</span>
          <span className="pill">Pay in 4</span>
          <span className="pill">Salary deduction</span>
        </div>

        <h3 className="section-title">Popular right now</h3>
        <div className="circle-grid">
          {shown.map((s) => (
            <button key={s.id} className="circle-store" onClick={() => setOpen(s)}>
              <Avatar name={s.name} color={s.color} size={68} />
              <span>{s.name}</span>
            </button>
          ))}
        </div>
        {!shown.length && stores.length > 0 && <p className="muted center">No stores match “{q}”.</p>}

        <h3 className="section-title">All partner stores</h3>
        <div className="list-card">
          {shown.map((s) => (
            <button key={s.id} className="row" onClick={() => setOpen(s)}>
              <Avatar name={s.name} color={s.color} />
              <div className="row-main"><b>{s.name}</b><small>{s.category} · {s.offer}</small></div>
              <Icon name="chevron" size={18} />
            </button>
          ))}
        </div>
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
