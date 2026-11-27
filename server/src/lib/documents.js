// ID photos: stored on disk outside the public web folder, with random file names.
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const KINDS = ['id_front', 'id_back', 'selfie'];
export const MAX_BYTES = 8 * 1024 * 1024;

const dir = process.env.UPLOAD_DIR
  || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../uploads');
fs.mkdirSync(dir, { recursive: true });

// Check the file really is an image by its first bytes, not just its name.
export function imageType(buf) {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.length > 12 && buf.subarray(0, 4).toString() === 'RIFF' && buf.subarray(8, 12).toString() === 'WEBP') return 'image/webp';
  return null;
}

export function saveFile(buf, mime) {
  const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[mime];
  const name = `${randomUUID()}.${ext}`;
  fs.writeFileSync(path.join(dir, name), buf, { mode: 0o600 });
  return name;
}

export const filePath = (name) => path.join(dir, path.basename(name));

export function removeFile(name) {
  try { fs.unlinkSync(filePath(name)); } catch { /* already gone */ }
}
