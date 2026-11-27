import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter, Routes, Route, Navigate, Outlet } from 'react-router-dom';
import './styles.css';
import { session } from './api.js';
import { TabBar } from './ui.jsx';
import Login from './screens/Login.jsx';
import Home from './screens/Home.jsx';
import Shop from './screens/Shop.jsx';
import Card from './screens/Card.jsx';
import Manage from './screens/Manage.jsx';
import Account from './screens/Account.jsx';
import Terminal from './screens/Terminal.jsx';

function AppShell() {
  if (!session.token) return <Navigate to="/login" replace />;
  return (
    <div className="app">
      <main className="screen"><Outlet /></main>
      <TabBar />
    </div>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/terminal" element={<Terminal />} />
        <Route element={<AppShell />}>
          <Route path="/" element={<Home />} />
          <Route path="/shop" element={<Shop />} />
          <Route path="/card" element={<Card />} />
          <Route path="/manage" element={<Manage />} />
          <Route path="/account" element={<Account />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  </React.StrictMode>
);
