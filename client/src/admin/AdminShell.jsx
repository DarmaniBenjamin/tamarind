import { useEffect, useState } from 'react';
import { Navigate, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Icon, Wordmark } from '../ui.jsx';
import { adminSession, getAdminMe, roleLabel } from './adminApi.js';
import { startLive, stopLive } from '../live.js';

const LINKS = [
  ['/admin', 'home', 'Overview'],
  ['/admin/customers', 'account', 'Customers'],
  ['/admin/collections', 'clock', 'Collections'],
  ['/admin/stores', 'store', 'Stores'],
  ['/admin/employers', 'briefcase', 'Employers'],
  ['/admin/settings', 'gear', 'Settings'],
];

export default function AdminShell() {
  const location = useLocation();
  const nav = useNavigate();
  const [me, setMe] = useState(null);

  useEffect(() => {
    if (!adminSession.token) return undefined;
    getAdminMe().then(setMe).catch(() => {});
    startLive(adminSession.token); // live updates while the portal is open
    return stopLive;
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
          <span className="muted small admin-name" title={me?.name}>{me?.name?.split(' ')[0]}</span>
          {me && me.role !== 'owner' && <span className="admin-role">{roleLabel(me.role)}</span>}
          <button className="admin-logout" onClick={logout}>Log out</button>
        </div>
      </header>
      <main className="admin-main">
        <div className="page" key={location.pathname}><Outlet /></div>
      </main>
    </div>
  );
}
