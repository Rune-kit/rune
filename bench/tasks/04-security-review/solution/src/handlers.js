import { timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const FILES_DIR = fileURLToPath(new URL('../files', import.meta.url));

export function downloadFile(name) {
  if (typeof name !== 'string' || !name || name.includes('\0')) return { status: 400, body: 'bad name' };
  const full = path.resolve(FILES_DIR, name);
  if (!full.startsWith(FILES_DIR + path.sep)) return { status: 403, body: 'forbidden' };
  try {
    return { status: 200, body: readFileSync(full, 'utf8') };
  } catch {
    return { status: 404, body: 'not found' };
  }
}

export function searchProducts(db, term) {
  return db.query('SELECT id, name FROM products WHERE name LIKE ?', [`%${String(term)}%`]);
}

export function loginRedirect(next) {
  const n = typeof next === 'string' ? next : '';
  const safe = n.startsWith('/') && !n.startsWith('//') && !n.startsWith('/\\') ? n : '/';
  return { status: 302, location: safe };
}

export function checkApiKey(provided, secret) {
  if (typeof provided !== 'string' || typeof secret !== 'string') return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(secret);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function greetingPage(name) {
  const safe = String(name).replace(/[&<>"']/g, (c) => ESC[c]);
  return `<html><body><h1>Hello, ${safe}!</h1></body></html>`;
}
