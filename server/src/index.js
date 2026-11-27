import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import api from './routes/api.js';
import sim from './routes/sim.js';
import admin from './routes/admin.js';
import signup from './routes/signup.js';
import events from './routes/events.js';
import documents from './routes/documents.js';
import store from './routes/store.js';
import employer from './routes/employer.js';
import { tx } from './db.js';
import { markLate } from './lib/loans.js';
import { sendReminders } from './lib/reminders.js';

const app = express();
// Behind nginx: take the customer's real IP from X-Forwarded-For, but only when the request comes
// from the same machine (nginx). Signed agreements record this IP.
app.set('trust proxy', 'loopback');
app.use(express.json({ limit: '100kb' }));

app.use('/api/sim', sim);
app.use('/api/admin', admin); // must come before /api, which requires a customer login
app.use('/api/auth', signup);
app.use('/api/events', events);
app.use('/api/me/documents', documents);
app.use('/api/store', store); // store portal
app.use('/api/employer', employer); // employer portal
app.use('/api', api);

// Serve the built React app (client/dist) in production.
const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../client/dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get('*', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

app.use((err, _req, res, _next) => {
  if (!err.status) console.error(err);
  res.status(err.status || 500).json({ error: err.status ? err.message : 'Something went wrong' });
});

// Check for missed payments at start-up and every hour, then send any payment reminders by text.
const daily = () => tx(markLate)
  .then((n) => n && console.log(`Marked ${n} plan(s) late`))
  .then(() => sendReminders())
  .then((r) => r.sent && console.log(`Sent ${r.sent} payment reminder(s)`))
  .catch(console.error);
daily();
setInterval(daily, 60 * 60 * 1000);

const port = Number(process.env.PORT || 4000);
app.listen(port, () => console.log(`Tamarind API on http://localhost:${port}`));
