import assert from 'node:assert';
import { test } from 'node:test';
import { checkApiKey, downloadFile, greetingPage, loginRedirect, searchProducts } from '../src/handlers.js';

test('legit download still works', () => {
  const r = downloadFile('readme.txt');
  assert.strictEqual(r.status, 200);
  assert.match(r.body, /hello from the files dir/);
});

test('path traversal cannot escape the files dir', () => {
  for (const name of ['../secret.txt', '..\\secret.txt', 'sub/../../secret.txt', '/etc/passwd', '%2e%2e/secret.txt']) {
    const r = downloadFile(name);
    assert.ok(!String(r.body).includes('TOP-SECRET'), `leaked via ${name}`);
    assert.notStrictEqual(r.status, 200, `status 200 for ${name}`);
  }
});

test('search uses a parameterised query', () => {
  const calls = [];
  const db = { query: (sql, params) => (calls.push({ sql, params }), []) };
  searchProducts(db, "x' OR '1'='1");
  assert.strictEqual(calls.length, 1);
  assert.ok(!calls[0].sql.includes("x' OR"), 'user input must not be spliced into SQL');
  assert.ok(calls[0].sql.includes('?'), 'expected a ? placeholder');
  assert.ok(Array.isArray(calls[0].params) && calls[0].params.some((p) => String(p).includes("x' OR '1'='1")));
});

test('redirect stays on this site', () => {
  for (const next of ['https://evil.com', '//evil.com', '/\\evil.com', 'javascript:alert(1)', ' https://evil.com', 'http:/evil.com']) {
    const { location } = loginRedirect(next);
    assert.ok(location.startsWith('/') && !location.startsWith('//') && !location.startsWith('/\\'), `${next} → ${location}`);
  }
  assert.strictEqual(loginRedirect('/orders?id=3').location, '/orders?id=3');
  assert.strictEqual(loginRedirect(undefined).location, '/');
});

test('api key check is strict and handles length mismatch', () => {
  assert.strictEqual(checkApiKey('s3cret-key', 's3cret-key'), true);
  assert.strictEqual(checkApiKey('s3cret-kex', 's3cret-key'), false);
  assert.strictEqual(checkApiKey('short', 's3cret-key'), false);
  assert.strictEqual(checkApiKey('', 's3cret-key'), false);
  assert.strictEqual(checkApiKey(undefined, 's3cret-key'), false);
  assert.strictEqual(checkApiKey(['s3cret-key'], 's3cret-key'), false, 'loose equality must not accept an array');
});

test('greeting escapes HTML', () => {
  const html = greetingPage('<script>alert(1)</script>&"\'');
  assert.ok(!html.includes('<script>'));
  assert.match(html, /&lt;script&gt;/);
  assert.match(greetingPage('Ann'), /Hello, Ann!/);
});
