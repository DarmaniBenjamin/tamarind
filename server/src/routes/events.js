// GET /api/events?token=...  Keeps the connection open and streams live updates.
// The token goes in the URL because the browser's EventSource can't send headers.
import { Router } from 'express';
import jwt from 'jsonwebtoken';
import { addClient } from '../lib/events.js';

const r = Router();

r.get('/', (req, res) => {
  let who;
  try {
    who = jwt.verify(String(req.query.token || ''), process.env.JWT_SECRET);
  } catch {
    return res.status(401).end();
  }
  if (who.role && who.role !== 'admin') return res.status(401).end(); // store and employer logins don't get live updates
  res.set({
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no', // stop proxies (nginx, SiteGround) from holding events back
  });
  res.flushHeaders();
  res.write('retry: 3000\n\n'); // browser reconnects after 3s if the connection drops

  const remove = addClient(who.role === 'admin' ? 'admin' : 'user', who.sub, res);
  const ping = setInterval(() => res.write(': ping\n\n'), 25000); // keeps the connection alive
  req.on('close', () => { clearInterval(ping); remove(); });
});

export default r;
