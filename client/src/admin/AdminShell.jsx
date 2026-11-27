import { useEffect, useState } from 'react';
import { Navigate, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Icon, Wordmark } from '../ui.jsx';
import { adminApi, adminSession } from './adminApi.js';

const LINKS = [
  ['/admin', 'home', 'Overview'],
  ['/admin/customers', 'account', 'Customers'],
  ['/admin/collections', 'clock', 'Collections'],
];

export default function AdminShell() {
  const location = useLocation();
  const nav = useNavigate();
  const [me, setMe] = useState(null);

  useEffect(() => {
    if (adminSession.token) adminApi('/me').then(setMe).catch(() => {});
  }, []);

  if (!adminSession.token) return <Navigate to="/admin/login" replace />;

  const logout = () => { adminSession.token = null; nav('/admin/login', { replace: true }); };

  return (
    <div className="admin">
      <header className="admin-top">
        <div className="admin-brand"><Wordmark size={22} /><span className="admin-badge">Admin</span></div>
        <nav aria-label="Admin">
          {LINKS.map(([to, icon, label]) => (
            <NavLink key={to} to={to} end={to === '/admin'} className={({ isActive }) => 'top-link' + (isActive ? ' active' : '')}>
              <Icon name={icon} size={18} />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="admin-user">
          <span className="muted small">{me?.name}</span>
          <button className="admin-logout" onClick={logout}>Log out</button>
        </div>
      </header>
      <main className="admin-main">
        <div className="page" key={location.pathname}><Outlet /></div>
      </main>
    </div>
  );
}
