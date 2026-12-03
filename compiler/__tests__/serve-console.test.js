import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { generateKey, hashKey } from '../serve/auth.js';
import { createConsoleMount } from '../serve/console-mount.js';

function req(port, p, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const r = http.request(
      { host: '127.0.0.1', port, path: p, method, headers: { host: `127.0.0.1:${port}`, ...headers } },
      (res) => {
        let data = '';
        res.on('data', (c) => (data += c));
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: data }));
      },
    );
    r.on('error', reject);
    if (body) r.write(body);
    r.end();
  });
}

/**
 * Free CI has no Business checkout. Stub the three modules the mount imports so
 * the login/cookie tests run everywhere; they still exercise the real auth path.
 */
function writeStubBusiness(root) {
  const lib = path.join(root, 'console', 'lib');
  mkdirSync(lib, { recursive: true });
  writeFileSync(path.join(root, 'console', 'cli.mjs'), 'export async function main() {}\n');
  writeFileSync(path.join(lib, 'collect.mjs'), 'export function collect() { return { company: "Test Co" }; }\n');
  writeFileSync(
    path.join(lib, 'render.mjs'),
    'export function renderHtml() { return `<!DOCTYPE html><title>Rune Business Console</title>Test Co`; }\n',
  );
  writeFileSync(
    path.join(lib, 'server.mjs'),
    `export function treeSignature() { return '1'; }
export function handleConsoleRequest(req, res, { html }) {
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(html);
}
`,
  );
}

describe('rune serve --console', () => {
  let dir, biz, mount, server, port, key;
  before(async () => {
    dir = mkdtempSync(path.join(os.tmpdir(), 'rune-serve-console-'));
    biz = mkdtempSync(path.join(os.tmpdir(), 'rune-serve-console-biz-'));
    writeStubBusiness(biz);
    mkdirSync(path.join(dir, '.rune', 'business'), { recursive: true });
    writeFileSync(
      path.join(dir, '.rune', 'business', 'context.md'),
      '---\ncompany: "Test Co"\njurisdiction: VN\n---\n',
    );
    key = generateKey();
    mount = await createConsoleMount({ businessRoot: biz, projectDir: dir, keyHash: hashKey(key) });
    server = http.createServer((req, res) => {
      const url = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
      mount.handle(req, res, url).then((ok) => {
        if (!ok && !res.headersSent) {
          res.writeHead(404);
          res.end('no');
        }
      });
    });
    port = await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
  });
  after(async () => {
    mount?.close();
    if (server) await new Promise((r) => server.close(() => r()));
    if (dir) rmSync(dir, { recursive: true, force: true });
    if (biz) rmSync(biz, { recursive: true, force: true });
  });

  test('GET /console is a key form, not a query-string login, and does not echo a key', async () => {
    const res = await req(port, '/console');
    assert.equal(res.status, 401);
    assert.match(res.body, /Serve key/);
    assert.doesNotMatch(res.body, /rune_sk_/);
    assert.match(res.body, /method="post"/i);
    const qs = await req(port, `/console?key=${encodeURIComponent(key)}`);
    assert.equal(qs.status, 401);
    assert.doesNotMatch(qs.headers.location || '', /key=/);
  });

  test('wrong key stays 401 and is not reflected; good key sets HttpOnly cookie and redirects without the key in the URL', async () => {
    const bad = await req(port, '/console/login', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: 'key=nope',
    });
    assert.equal(bad.status, 401);
    assert.doesNotMatch(bad.body, /nope/);
    assert.ok(!bad.headers['set-cookie']);
    const ok = await req(port, '/console/login', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: `key=${encodeURIComponent(key)}`,
    });
    assert.equal(ok.status, 302);
    assert.equal(ok.headers.location, '/console/');
    assert.doesNotMatch(ok.headers.location, /key=/);
    const cookie = ok.headers['set-cookie'][0];
    assert.match(cookie, /HttpOnly/i);
    assert.match(cookie, /SameSite=Strict/i);
    const page = await req(port, '/console/', { headers: { cookie: cookie.split(';')[0] } });
    assert.equal(page.status, 200, page.body.slice(0, 200));
    assert.match(page.body, /Test Co/);
    assert.match(page.body, /Rune Business Console/);
  });
});
