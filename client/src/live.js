// Live updates: one connection to /api/events while the app is open.
// Screens call useLive(handler) to refresh their data when something changes.
import { useEffect, useRef } from 'react';

const listeners = new Set();
let source = null;
let current = null;

export function startLive(token) {
  if (!token || (source && current === token)) return;
  stopLive();
  current = token;
  source = new EventSource(`/api/events?token=${encodeURIComponent(token)}`);
  source.onmessage = (e) => {
    let event;
    try { event = JSON.parse(e.data); } catch { return; }
    listeners.forEach((fn) => fn(event));
  };
}

export function stopLive() {
  if (source) source.close();
  source = null;
  current = null;
}

export function useLive(handler) {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    const fn = (event) => ref.current(event);
    listeners.add(fn);
    return () => listeners.delete(fn);
  }, []);
}
