import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter, Routes, Route, Navigate, Outlet, useLocation } from 'react-router-dom';
import './styles.css';
import './responsive.css';
import './motion.css';
import { session } from './api.js';
import { TopNav, TabBar } from './ui.jsx';
import Login from './screens/Login.jsx';
import Landing from './screens/Landing.jsx';
import Signup from './screens/Signup.jsx';
import VerifyPage from './screens/IdPhotos.jsx';
import Agreement, { TermsGate, TermsPage } from './screens/Agreement.jsx';
import { PasscodeGate } from './screens/Passcode.jsx';
import { useEffect } from 'react';
import { startLive, stopLive } from './live.js';
import Home from './screens/Home.jsx';
import Card from './screens/Card.jsx';
import Manage from './screens/Manage.jsx';
import Account from './screens/Account.jsx';
import Terminal from './screens/Terminal.jsx';
import './admin/admin.css';
import AdminLogin from './admin/AdminLogin.jsx';
import AdminShell from './admin/AdminShell.jsx';
import Overview from './admin/Overview.jsx';
import Customers from './admin/Customers.jsx';
import Customer from './admin/Customer.jsx';
import Collections from './admin/Collections.jsx';
import Settings from './admin/Settings.jsx';
import Stores from './admin/Stores.jsx';
import Store from './admin/Store.jsx';
import Employers from './admin/Employers.jsx';
import Employer from './admin/Employer.jsx';
import StorePortal, { StoreLogin } from './store/StorePortal.jsx';
import EmployerPortal, { EmployerLogin } from './employer/EmployerPortal.jsx';

function AppShell() {
  const location = useLocation();
  useEffect(() => { startLive(session.token); return stopLive; }, []); // live updates while the app is open
  if (!session.token) return <Navigate to="/welcome" replace />;
  return (
    <div className="app">
      <TermsGate />
      <PasscodeGate />
      <TopNav />
      <main className="screen">
        {/* key makes each screen play its entrance animation */}
        <div className="page" key={location.pathname}><Outlet /></div>
      </main>
      <TabBar />
    </div>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/welcome" element={<Landing />} />
        <Route path="/login" element={<Login />} />
        <Route path="/signup" element={<Signup />} />
        <Route path="/verify" element={<VerifyPage />} />
        <Route path="/agreement" element={<Agreement />} />
        <Route path="/terms" element={<TermsPage />} />
        <Route path="/terminal" element={<Terminal />} />
        <Route path="/store/login" element={<StoreLogin />} />
        <Route path="/store" element={<StorePortal />} />
        <Route path="/employer/login" element={<EmployerLogin />} />
        <Route path="/employer" element={<EmployerPortal />} />
        <Route path="/admin/login" element={<AdminLogin />} />
        <Route path="/admin" element={<AdminShell />}>
          <Route index element={<Overview />} />
          <Route path="customers" element={<Customers />} />
          <Route path="customers/:id" element={<Customer />} />
          <Route path="collections" element={<Collections />} />
          <Route path="stores" element={<Stores />} />
          <Route path="stores/:id" element={<Store />} />
          <Route path="employers" element={<Employers />} />
          <Route path="employers/:id" element={<Employer />} />
          <Route path="settings" element={<Settings />} />
        </Route>
        <Route element={<AppShell />}>
          <Route path="/" element={<Home />} />
          <Route path="/card" element={<Card />} />
          <Route path="/manage" element={<Manage />} />
          <Route path="/account" element={<Account />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  </React.StrictMode>
);
