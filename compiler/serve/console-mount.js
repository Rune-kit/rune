/**
 * Optional `/console` mount for `rune serve --console`.
 * Auth is the existing serve key: a login form sets an HttpOnly cookie; the key
 * never appears in a URL or in logs. The page itself is the Business Console.
 */

import { existsSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { verifyKey } from './auth.js';

const COOKIE = 'rune_serve_console';
const PREFIX = '/console';

function cookieVal(req) {
  const m = String(req.headers.cookie || '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`));
  return m ? decodeURIComponent(m[1]) : '';
}

function send(res, code, body, headers = {}) {
  res.writeHead(code, {
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    ...headers,
  });
  res.end(body);
}

function loginPage({ error = false, prefix = PREFIX } = {}) {
  const err = error ? '<p class="err">That key was not accepted. It is not logged.</p>' : '';
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Rune Business Console — sign in</title>
<style>
  body{font:16px/1.45 system-ui,sans-serif;max-width:28rem;margin:12vh auto;padding:0 1.25rem;color:#111}
  label{display:block;font-weight:600;margin:0 0 .4rem}
  input{width:100%;box-sizing:border-box;padding:.55rem .6rem;font:inherit;border:1px solid #ccc;border-radius:8px}
  button{margin-top:1rem;padding:.55rem 1rem;font:inherit;border-radius:8px;border:1px solid #222;background:#111;color:#fff;cursor:pointer}
  .err{color:#a40000}
  p{color:#444}
</style></head>
<body>
  <h1>Business Console</h1>
  <p>Enter your <code>rune serve</code> key. It is stored in an HttpOnly cookie and is never put in the URL or in server logs.</p>
  ${err}
  <form method="post" action="${prefix}/login" autocomplete="off">
    <label for="key">Serve key</label>
    <input id="key" name="key" type="password" required autofocus>
    <button type="submit">Open console</button>
  </form>
</body></html>`;
}

async function readForm(req, limit = 8 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > limit) {
      const err = new Error('too large');
      err.status = 413;
      throw err;
    }
    chunks.push(c);
  }
  return new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
}

/**
 * @param {{
 *   businessRoot: string,
 *   projectDir: string,
 *   keyHash: string | (() => string),
 *   prefix?: string,
 *   log?: (line: string) => void,
 * }} opts
 */
export async function createConsoleMount({ businessRoot, projectDir, keyHash, prefix = PREFIX, log = () => {} }) {
  const entry = path.join(businessRoot, 'console', 'lib', 'server.mjs');
  const cli = path.join(businessRoot, 'console', 'cli.mjs');
  const collectPath = path.join(businessRoot, 'console', 'lib', 'collect.mjs');
  const renderPath = path.join(businessRoot, 'console', 'lib', 'render.mjs');
  if (!existsSync(entry) || !existsSync(cli)) {
    throw new Error(`rune serve --console needs Rune Business with console/ at ${businessRoot}`);
  }
  const { handleConsoleRequest, treeSignature } = await import(pathToFileURL(entry).href);
  const { collect } = await import(pathToFileURL(collectPath).href);
  const { renderHtml } = await import(pathToFileURL(renderPath).href);

  const build = () => renderHtml(collect({ projectDir, businessRoot }), { live: true, base: prefix });
  let html = build();
  const clients = new Set();
  const watchDir = path.join(projectDir, '.rune');
  let sig = treeSignature(watchDir);
  const timer = setInterval(() => {
    const next = treeSignature(watchDir);
    if (next === sig) return;
    sig = next;
    try {
      html = build();
    } catch (err) {
      log(`console rebuild failed: ${err.message}`);
      return;
    }
    for (const c of clients) c.write('event: reload\ndata: 1\n\n');
  }, 400);
  timer.unref();

  const expected = () => (typeof keyHash === 'function' ? keyHash() : keyHash);
  const authorized = (req) => verifyKey(cookieVal(req), expected());

  async function handle(req, res, url) {
    const pathname = url.pathname;
    if (pathname !== prefix && !pathname.startsWith(`${prefix}/`)) return false;

    if (pathname === `${prefix}/login` && req.method === 'POST') {
      let key = '';
      try {
        const form = await readForm(req);
        key = String(form.get('key') || '').trim();
      } catch {
        send(res, 400, 'Bad request', { 'content-type': 'text/plain; charset=utf-8' });
        return true;
      }
      if (!verifyKey(key, expected())) {
        log('console auth failed');
        send(res, 401, loginPage({ error: true, prefix }), { 'content-type': 'text/html; charset=utf-8' });
        return true;
      }
      const secure = String(req.headers['x-forwarded-proto'] || '').includes('https') || false;
      send(res, 302, '', {
        location: `${prefix}/`,
        'set-cookie': `${COOKIE}=${encodeURIComponent(key)}; HttpOnly; SameSite=Strict; Path=${prefix}${secure ? '; Secure' : ''}`,
      });
      return true;
    }

    if (!authorized(req)) {
      send(res, 401, loginPage({ prefix }), { 'content-type': 'text/html; charset=utf-8' });
      return true;
    }

    handleConsoleRequest(req, res, {
      html,
      clients,
      writable: true,
      projectDir,
      businessRoot,
      strip: prefix,
    });
    return true;
  }

  return {
    handle,
    close: () => {
      clearInterval(timer);
      for (const c of clients) c.end();
    },
  };
}
