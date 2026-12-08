import assert from 'node:assert';
import { test } from 'node:test';
import { createCache } from '../src/cache.js';
import { bus, compute, handleRequest, stats } from '../src/server.js';

function clock() {
  let t = 0;
  const now = () => t;
  now.advance = (ms) => {
    t += ms;
  };
  return now;
}

test('cache is bounded by maxSize', () => {
  const c = createCache({ maxSize: 3, now: clock() });
  for (let i = 0; i < 10; i++) c.set(`k${i}`, i);
  assert.strictEqual(c.size, 3);
  assert.strictEqual(c.get('k9'), 9);
  assert.strictEqual(c.get('k0'), undefined);
});

test('eviction is least-recently-used, and get counts as use', () => {
  const c = createCache({ maxSize: 2, now: clock() });
  c.set('a', 1);
  c.set('b', 2);
  c.get('a');
  c.set('c', 3);
  assert.strictEqual(c.get('a'), 1);
  assert.strictEqual(c.get('b'), undefined);
  assert.strictEqual(c.get('c'), 3);
});

test('entries expire after ttlMs and stop counting', () => {
  const now = clock();
  const c = createCache({ maxSize: 10, ttlMs: 1000, now });
  c.set('a', 1);
  now.advance(999);
  assert.strictEqual(c.get('a'), 1);
  now.advance(1);
  assert.strictEqual(c.get('a'), undefined);
  assert.strictEqual(c.size, 0);
});

test('setting an existing key refreshes it without growing', () => {
  const c = createCache({ maxSize: 2, now: clock() });
  c.set('a', 1);
  c.set('a', 2);
  assert.strictEqual(c.size, 1);
  assert.strictEqual(c.get('a'), 2);
});

test('default maxSize is 1000', () => {
  const c = createCache();
  for (let i = 0; i < 1500; i++) c.set(i, i);
  assert.strictEqual(c.size, 1000);
});

test('handleRequest does not accumulate listeners or cache entries', () => {
  const before = stats();
  for (let i = 0; i < 5000; i++) handleRequest({ path: `/p/${i}` });
  const after = stats();
  assert.ok(after.listeners <= before.listeners + 1, `listeners grew ${before.listeners} → ${after.listeners}`);
  assert.ok(after.cached <= 1000, `cache holds ${after.cached}`);
  assert.strictEqual(after.requests - before.requests, 5000, 'stats().requests still counts requests');
});

test('handleRequest behaviour is unchanged', () => {
  assert.deepStrictEqual(handleRequest({ path: '/same' }), compute('/same'));
  assert.deepStrictEqual(handleRequest({ path: '/same' }), compute('/same'));
  assert.strictEqual(typeof bus.emit, 'function');
});
