import { useEffect, useRef, useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { initials, money } from './api.js';

// ---------- Icons (simple line icons, 24x24) ----------
const P = {
  home: 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z',
  card: 'M3 6h18v12H3zM3 10h18M7 15h4',
  manage: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zm0 4v10m3-8.5c-.6-.9-1.7-1.5-3-1.5-1.7 0-3 1-3 2.3s1.2 2 3 2.4 3 1.1 3 2.4-1.3 2.4-3 2.4c-1.4 0-2.6-.6-3.2-1.6',
  account: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm-7 9a7 7 0 0 1 14 0',
  bell: 'M6 16V11a6 6 0 1 1 12 0v5l2 2H4zm4 4h4',
  gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm7.4-3a7.4 7.4 0 0 0-.1-1.2l2-1.6-2-3.4-2.4.9a7.5 7.5 0 0 0-2-1.2L14.5 3h-5l-.4 2.5a7.5 7.5 0 0 0-2 1.2l-2.4-.9-2 3.4 2 1.6a7.4 7.4 0 0 0 0 2.4l-2 1.6 2 3.4 2.4-.9a7.5 7.5 0 0 0 2 1.2l.4 2.5h5l.4-2.5a7.5 7.5 0 0 0 2-1.2l2.4.9 2-3.4-2-1.6c.1-.4.1-.8.1-1.2z',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zm9 3-4.3-4.3',
  chevron: 'm9 6 6 6-6 6',
  back: 'm15 6-6 6 6 6',
  lock: 'M6 11h12v10H6zm2 0V8a4 4 0 0 1 8 0v3',
  bolt: 'M13 2 4 14h7l-1 8 9-12h-7z',
  eye: 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12zm10 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zm0-13v5l3 2',
  tag: 'M3 12V4h8l10 10-8 8zm5-4h.01',
  x: 'M6 6l12 12M18 6 6 18',
  check: 'm5 12 5 5 9-10',
  store: 'M4 9 5.5 4h13L20 9M4 9h16M4 9v11h16V9M9 20v-6h6v6',
  download: 'M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5M5 19h14',
  doc: 'M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6',
  briefcase: 'M4 8h16v11H4zM9 8V5h6v3M4 13h16',
  plus: 'M12 5v14M5 12h14',
  send: 'M21 3 10 14M21 3l-7 18-4-7-7-4z',
  wallet: 'M4 7h15a1 1 0 0 1 1 1v11H4zM4 7l12-3v3M16 13h.01',
  receipt: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6M9 16h3',
  users: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zm-6 9a6 6 0 0 1 12 0M16 4.5a3.5 3.5 0 0 1 0 6.5M18 14.2a6 6 0 0 1 3 5.8',
};

export function Icon({ name, size = 22, stroke = 1.8, ...rest }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...rest}>
      <path d={P[name]} />
    </svg>
  );
}

// ---------- Brand ----------
export function Wordmark({ size = 26 }) {
  return (
    <span className="wordmark" style={{ fontSize: size }}>
      tamarind<span className="wordmark-dot" />
    </span>
  );
}

export function Avatar({ name, color, size = 38 }) {
  return (
    <span className="avatar" style={{ width: size, height: size, background: color || 'var(--surface-3)', fontSize: size * 0.34 }}>
      {initials(name || '?')}
    </span>
  );
}

// Money that counts up to its value (skipped when the user prefers less motion).
export function CountUp({ cents, whole = false }) {
  const [value, setValue] = useState(0);
  const from = useRef(0);
  useEffect(() => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const start = performance.now();
    const a = from.current;
    const b = cents || 0;
    const duration = reduce ? 0 : 700;
    let raf;
    const tick = (now) => {
      const p = duration ? Math.min(1, (now - start) / duration) : 1;
      const eased = 1 - Math.pow(1 - p, 3);
      let v = a + (b - a) * eased;
      v = whole ? Math.round(v / 100) * 100 : Math.round(v);
      setValue(p === 1 ? b : v);
      if (p < 1) raf = requestAnimationFrame(tick);
      else from.current = b;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [cents, whole]);
  return <>{money(value, { whole })}</>;
}

export const Spinner = () => <span className="spinner" aria-hidden="true" />;

// ---------- Layout ----------
export function TopBar({ title, children, back, className = '' }) {
  const nav = useNavigate();
  return (
    <header className={'topbar ' + className}>
      <div className="topbar-left">
        {back && (
          <button className="icon-btn" onClick={() => nav(-1)} aria-label="Back"><Icon name="back" /></button>
        )}
        {typeof title === 'string' ? <h1>{title}</h1> : title}
      </div>
      <div className="topbar-actions">{children}</div>
    </header>
  );
}

const TABS = [
  ['/', 'home', 'Home'],
  ['/card', 'card', 'Card'],
  ['/manage', 'manage', 'Manage'],
  ['/account', 'account', 'Account'],
];

// Bottom tab bar: phones and tablets.
export function TabBar() {
  return (
    <nav className="tabbar" aria-label="Main">
      {TABS.map(([to, icon, label]) => (
        <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => 'tab' + (isActive ? ' active' : '')}>
          <span className="tab-icon"><Icon name={icon} size={22} /></span>
          <span>{label}</span>
        </NavLink>
      ))}
    </nav>
  );
}

// Top navigation bar: desktop. Logo left, menu centred, demo link right.
export function TopNav() {
  return (
    <header className="topnav">
      <div className="topnav-brand"><Wordmark size={24} /></div>
      <nav aria-label="Main">
        {TABS.map(([to, icon, label]) => (
          <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => 'top-link' + (isActive ? ' active' : '')}>
            <Icon name={icon} size={18} />
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>
      <a className="top-link topnav-demo" href="/terminal" target="_blank" rel="noreferrer">
        <Icon name="store" size={18} />
        <span>Store terminal</span>
      </a>
    </header>
  );
}

// Bottom sheet on phones (drag down to close), centred dialog on bigger screens.
// Keeps its content on screen while the close animation plays.
export function Sheet({ open, onClose, title, children }) {
  const [render, setRender] = useState(open);
  const [closing, setClosing] = useState(false);
  const [drag, setDrag] = useState(0);
  const startY = useRef(null);
  const last = useRef({ title, children });
  if (open) last.current = { title, children };

  useEffect(() => {
    if (open) {
      setRender(true);
      setClosing(false);
      setDrag(0);
      return undefined;
    }
    if (!render) return undefined;
    setClosing(true);
    const t = setTimeout(() => { setRender(false); setClosing(false); setDrag(0); }, 220);
    return () => clearTimeout(t);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!render) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [render]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!render) return null;

  const isPhone = () => window.matchMedia('(max-width: 639px)').matches;
  const down = (e) => {
    if (!isPhone() || e.target.closest('button')) return;
    startY.current = e.clientY;
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = (e) => { if (startY.current !== null) setDrag(Math.max(0, e.clientY - startY.current)); };
  const up = () => {
    if (startY.current === null) return;
    startY.current = null;
    if (drag > 90) onClose(); else setDrag(0);
  };

  const { title: t, children: c } = last.current;
  return (
    <div className={'sheet-backdrop' + (closing ? ' closing' : '')} onClick={onClose}>
      <div
        className={'sheet' + (closing ? ' closing' : '') + (startY.current !== null ? ' dragging' : '')}
        style={drag ? { transform: `translateY(${drag}px)` } : undefined}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={t}
      >
        <div className="sheet-grab" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
          <div className="sheet-handle" />
          <div className="sheet-head">
            <h2>{t}</h2>
            <button className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="x" /></button>
          </div>
        </div>
        {c}
      </div>
    </div>
  );
}

export function Skeleton({ h = 80 }) {
  return <div className="skeleton" style={{ height: h }} />;
}

export function Toast({ msg }) {
  return msg ? <div className="toast" role="status">{msg}</div> : null;
}
