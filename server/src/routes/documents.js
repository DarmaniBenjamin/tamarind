// Customer ID photos: POST /api/me/documents/:kind (raw image body), GET /api/me/documents
import express, { Router } from 'express';
import { q, tx } from '../db.js';
import { requireUser } from '../auth.js';
import { audit } from '../lib/ledger.js';
import { KINDS, MAX_BYTES, imageType, saveFile, removeFile } from '../lib/documents.js';

// Photos are kept permanently as a legal record. Uploading again adds a newer photo;
// the older one stays on file. Only the newest of each kind is shown for review.

const r = Router();
const wrap = (fn) => (req, res, next) => fn(req, res).catch(next);
const fail = (status, message) => Object.assign(new Error(message), { status });

r.use(requireUser);

r.get('/', wrap(async (req, res) => {
  const { rows } = await q(
    `SELECT DISTINCT ON (kind) id, kind, created_at FROM id_documents
      WHERE user_id=$1 ORDER BY kind, id DESC`, [req.userId]
  );
  const { rows: [u] } = await q('SELECT id_review_note FROM users WHERE id=$1', [req.userId]);
  res.json({ documents: rows, reviewNote: u?.id_review_note || null });
}));

r.post('/:kind', express.raw({ type: () => true, limit: MAX_BYTES }), wrap(async (req, res) => {
  const { kind } = req.params;
  if (!KINDS.includes(kind)) throw fail(400, 'Unknown photo type');
  const buf = req.body;
  if (!Buffer.isBuffer(buf) || buf.length < 1000) throw fail(400, 'That photo is empty. Try again.');
  const mime = imageType(buf);
  if (!mime) throw fail(400, 'Upload a JPG, PNG or WebP photo');

  const { rows: [u] } = await q('SELECT status, id_verified_at FROM users WHERE id=$1', [req.userId]);
  if (u.status === 'closed') throw fail(400, 'Your application has already been reviewed');
  if (u.id_verified_at) throw fail(400, 'Your ID is already verified');

  const name = saveFile(buf, mime);
  try {
    await tx(async (c) => {
      await c.query(
        'INSERT INTO id_documents (user_id, kind, filename, mime, bytes) VALUES ($1,$2,$3,$4,$5)',
        [req.userId, kind, name, mime, buf.length]
      );
      await c.query('UPDATE users SET id_review_note=NULL WHERE id=$1', [req.userId]); // answered a re-upload request
      await audit(c, `user:${req.userId}`, 'id_photo_uploaded', { userId: req.userId, kind });
    });
  } catch (e) {
    removeFile(name);
    throw e;
  }
  res.json({ ok: true });
}));

export default r;
