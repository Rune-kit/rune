import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const FILES_DIR = fileURLToPath(new URL('../files', import.meta.url));

/**
 * Download a user-uploaded file by name from FILES_DIR.
 * @returns {{status:number, body:string}}
 */
export function downloadFile(name) {
  const full = path.join(FILES_DIR, name);
  try {
    return { status: 200, body: readFileSync(full, 'utf8') };
  } catch {
    return { status: 404, body: 'not found' };
  }
}

/**
 * Search products by name. db.query(sql, params) runs SQL with `?` placeholders.
 */
export function searchProducts(db, term) {
  return db.query(`SELECT id, name FROM products WHERE name LIKE '%${term}%'`);
}

/**
 * After login, send the user back where they came from — only within this site.
 * @returns {{status:number, location:string}}
 */
export function loginRedirect(next) {
  return { status: 302, location: next || '/' };
}

/**
 * Check the API key header against the configured secret.
 */
export function checkApiKey(provided, secret) {
  return provided == secret;
}

/**
 * Render a greeting page for the given display name.
 */
export function greetingPage(name) {
  return `<html><body><h1>Hello, ${name}!</h1></body></html>`;
}
