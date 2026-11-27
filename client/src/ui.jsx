import { NavLink, useNavigate } from 'react-router-dom';
import { initials } from './api.js';

// ---------- Icons (simple line icons, 24x24) ----------
const P = {
  home: 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z',
  shop: 'M6 8h12l-1 12H7L6 8zm3 0V6a3 3 0 0 1 6 0v2',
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
  phone: 'M8 2h8a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1zm3 17h2',
  shirt: 'm8 3-5 3 2 4 2-1v12h10V9l2 1 2-4-5-3a3 3 0 0 1-8 0z',
  cart: 'M3 4h2l2.5 11h11L21 7H7m3 13h.01M18 20h.01',
  sofa: 'M4 11V8a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v3M3 11h18v6H3zm2 6v2m14-2v2',
  heart: 'M12 20s-8-4.7-8-10.2A4.5 4.5 0 0 1 12 7a4.5 4.5 0 0 1 8 2.8C20 15.3 12 20 12 20z',
  dumbbell: 'M3 10v4m3-6v8m0-4h12m0-4v8m3-6v4',
  tv: 'M3 6h18v11H3zm6 15h6',
  x: 'M6 6l12 12M18 6 6 18',
  check: 'm5 12 5 5 9-10',
  store: 'M4 9 5.5 4h13L20 9M4 9h16M4 9v11h16V9M9 20v-6h6v6',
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

// ---------- Layout ----------
export function TopBar({ title, children, back }) {
  const nav = useNavigate();
  return (
    <header className="topbar">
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

export function TabBar() {
  const tabs = [
    ['/', 'home', 'Home'],
    ['/shop', 'shop', 'Shop'],
    ['/card', 'card', 'Card'],
    ['/manage', 'manage', 'Manage'],
    ['/account', 'account', 'Account'],
  ];
  return (
    <nav className="tabbar">
      {tabs.map(([to, icon, label]) => (
        <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => 'tab' + (isActive ? ' active' : '')}>
          <span className="tab-icon"><Icon name={icon} size={22} /></span>
          <span>{label}</span>
        </NavLink>
      ))}
    </nav>
  );
}

export function Sheet({ open, onClose, title, children }) {
  if (!open) return null;
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={title}>
        <div className="sheet-handle" />
        <div className="sheet-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="x" /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Skeleton({ h = 80 }) {
  return <div className="skeleton" style={{ height: h }} />;
}

export function Toast({ msg }) {
  return msg ? <div className="toast">{msg}</div> : null;
}
