import assert from 'node:assert';
import { test } from 'node:test';
import { createApp } from '../src/middleware.js';
import { createRateLimiter } from '../src/rate-limiter.js';

function clock(start = 0) {
  let t = start;
  const now = () => t;
  now.advance = (ms) => {
    t += ms;
  };
  return now;
}

test('allows up to limit, then rejects with remaining and retryAfter', () => {
  const now = clock(1000);
  const rl = createRateLimiter({ limit: 3, windowMs: 1000, now });
  assert.deepStrictEqual(rl.hit('a'), { allowed: true, remaining: 2, retryAfterMs: 0 });
  now.advance(100);
  assert.deepStrictEqual(rl.hit('a'), { allowed: true, remaining: 1, retryAfterMs: 0 });
  now.advance(100);
  assert.deepStrictEqual(rl.hit('a'), { allowed: true, remaining: 0, retryAfterMs: 0 });
  now.advance(100);
  const r = rl.hit('a');
  assert.strictEqual(r.allowed, false);
  assert.strictEqual(r.remaining, 0);
  assert.strictEqual(r.retryAfterMs, 700);
});

test('window slides: the oldest request leaving frees one slot', () => {
  const now = clock();
  const rl = createRateLimiter({ limit: 2, windowMs: 1000, now });
  rl.hit('k');
  now.advance(500);
  rl.hit('k');
  now.advance(499);
  assert.strictEqual(rl.hit('k').allowed, false);
  now.advance(1);
  assert.strictEqual(rl.hit('k').allowed, true, 'first request is now outside the window');
  assert.strictEqual(rl.hit('k').allowed, false);
});

test('rejected requests are not counted', () => {
  const now = clock();
  const rl = createRateLimiter({ limit: 1, windowMs: 1000, now });
  rl.hit('x');
  for (let i = 0; i < 50; i++) {
    now.advance(10);
    rl.hit('x');
  }
  now.advance(500);
  assert.strictEqual(rl.hit('x').allowed, true);
});

test('keys are isolated', () => {
  const rl = createRateLimiter({ limit: 1, windowMs: 1000, now: clock() });
  assert.strictEqual(rl.hit('a').allowed, true);
  assert.strictEqual(rl.hit('b').allowed, true);
  assert.strictEqual(rl.hit('a').allowed, false);
});

test('idle keys are dropped (no unbounded growth)', () => {
  const now = clock();
  const rl = createRateLimiter({ limit: 5, windowMs: 1000, now });
  for (let i = 0; i < 1000; i++) rl.hit(`client-${i}`);
  now.advance(5000);
  rl.hit('fresh');
  assert.ok(rl.size() <= 1, `still tracking ${rl.size()} keys`);
});

test('middleware returns 429 with Retry-After in whole seconds', () => {
  const now = clock();
  const app = createApp({ limiter: createRateLimiter({ limit: 2, windowMs: 60000, now }) });
  const req = { ip: '9.9.9.9', path: '/api' };
  assert.strictEqual(app.handle(req).status, 200);
  now.advance(100);
  assert.strictEqual(app.handle(req).status, 200);
  now.advance(100);
  const res = app.handle(req);
  assert.strictEqual(res.status, 429);
  const header = res.headers['Retry-After'] ?? res.headers['retry-after'];
  assert.strictEqual(String(header), '60');
  assert.strictEqual(app.handle({ ip: '8.8.8.8', path: '/api' }).status, 200);
});
