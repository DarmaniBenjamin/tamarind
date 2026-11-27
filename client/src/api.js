// Small fetch wrapper: adds the login token, throws readable errors.
import { useEffect, useState } from 'react';

// Server settings the app needs before login: { demo, phoneCodes }. Asked once per page load.
// demo: DEMO_MODE in the server's .env. phoneCodes: sign-up texts a code (admin Settings).
let configAsk;
export const getConfig = () => (configAsk ||= fetch('/api/config')
  .then((r) => (r.ok ? r.json() : {})).catch(() => ({})));
// null while loading, then the config.
export function useConfig() {
  const [config, setConfig] = useState(null);
  useEffect(() => { getConfig().then(setConfig); }, []);
  return config;
}
// null while loading, then true or false.
export function useDemo() {
  const config = useConfig();
  return config ? config.demo === true : null;
}

export const session = {
  get token() { return localStorage.getItem('tm_token'); },
  set token(v) { v ? localStorage.setItem('tm_token', v) : localStorage.removeItem('tm_token'); },
  get phone() { return localStorage.getItem('tm_phone'); },
  set phone(v) { v ? localStorage.setItem('tm_phone', v) : localStorage.removeItem('tm_phone'); },
};

export async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(`/api${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(session.token ? { Authorization: `Bearer ${session.token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== '/auth/login') {
    session.token = null;
    window.location.href = '/login';
  }
  // Blocked by staff: sign out and explain on the login screen.
  if (res.status === 403 && data.blocked && path !== '/auth/login') {
    session.token = null;
    try { sessionStorage.setItem('tm_notice', data.error); } catch { /* storage unavailable */ }
    window.location.href = '/login';
  }
  if (!res.ok) throw Object.assign(new Error(data.error || 'Request failed'), { status: res.status });
  return data;
}

// Upload one ID photo (raw image body).
export async function uploadPhoto(kind, blob) {
  const res = await fetch(`/api/me/documents/${kind}`, {
    method: 'POST',
    headers: { 'Content-Type': blob.type || 'image/jpeg', Authorization: `Bearer ${session.token}` },
    body: blob,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Upload failed. Try again.');
  return data;
}

// Money is stored in cents. EC$ formatting.
export const money = (cents, { whole = false } = {}) => {
  const v = (cents || 0) / 100;
  const digits = whole && Number.isInteger(v) ? 0 : 2;
  return 'EC$' + v.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
};

export const shortDate = (d) =>
  new Date(String(d).length === 10 ? d + 'T12:00:00' : d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

export const initials = (name) => name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
