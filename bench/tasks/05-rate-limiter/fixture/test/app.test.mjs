import assert from 'node:assert';
import { test } from 'node:test';
import { createApp } from '../src/middleware.js';

test('serves requests', () => {
  const app = createApp({ limiter: { hit: () => ({ allowed: true, remaining: 1, retryAfterMs: 0 }) } });
  assert.strictEqual(app.handle({ ip: '1.1.1.1', path: '/' }).status, 200);
});
