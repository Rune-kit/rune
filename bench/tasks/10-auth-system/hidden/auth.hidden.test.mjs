import assert from 'node:assert';
import { test } from 'node:test';
import { AuthError, createAuth } from '../src/auth.js';

const PW = 'correct horse battery';
function clock() {
  let t = 1_700_000_000_000;
  const now = () => t;
  now.advance = (ms) => {
    t += ms;
  };
  return now;
}
function code(fn) {
  try {
    fn();
  } catch (e) {
    assert.ok(e instanceof AuthError, `expected AuthError, got ${e && e.message}`);
    return e.code;
  }
  return 'NO_ERROR';
}

test('register + login + authenticate', () => {
  const a = createAuth({ now: clock() });
  a.register('Ann@Example.com ', PW);
  const s = a.login('ann@example.com', PW);
  assert.match(s.token, /^[0-9a-f]{64}$/);
  assert.deepStrictEqual(a.authenticate(s.token), { email: 'ann@example.com' });
});

test('passwords are stored salted, never in clear', () => {
  const a = createAuth({ now: clock() });
  a.register('a@x.io', PW);
  a.register('b@x.io', PW);
  const ra = JSON.stringify(a._users.get('a@x.io'));
  const rb = JSON.stringify(a._users.get('b@x.io'));
  assert.ok(!ra.includes(PW) && !rb.includes(PW), 'plaintext password stored');
  assert.notStrictEqual(ra.replace('a@x.io', ''), rb.replace('b@x.io', ''), 'same password must hash differently (salt)');
});

test('validation: weak password, duplicate email (case-insensitive)', () => {
  const a = createAuth({ now: clock() });
  assert.strictEqual(code(() => a.register('c@x.io', 'short')), 'WEAK_PASSWORD');
  a.register('c@x.io', PW);
  assert.strictEqual(code(() => a.register(' C@X.IO', PW)), 'EMAIL_TAKEN');
});

test('wrong password and unknown email give the same error', () => {
  const a = createAuth({ now: clock() });
  a.register('d@x.io', PW);
  assert.strictEqual(code(() => a.login('d@x.io', 'wrong password!')), 'INVALID_CREDENTIALS');
  assert.strictEqual(code(() => a.login('nobody@x.io', PW)), 'INVALID_CREDENTIALS');
});

test('lockout after 5 failures for 15 minutes, then unlock', () => {
  const now = clock();
  const a = createAuth({ now });
  a.register('e@x.io', PW);
  for (let i = 0; i < 5; i++) assert.strictEqual(code(() => a.login('e@x.io', 'bad password!!')), 'INVALID_CREDENTIALS');
  assert.strictEqual(code(() => a.login('e@x.io', PW)), 'LOCKED');
  now.advance(15 * 60 * 1000 - 1);
  assert.strictEqual(code(() => a.login('e@x.io', PW)), 'LOCKED');
  now.advance(1);
  assert.strictEqual(code(() => a.login('e@x.io', PW)), 'NO_ERROR');
});

test('a successful login resets the failure counter', () => {
  const a = createAuth({ now: clock() });
  a.register('f@x.io', PW);
  for (let i = 0; i < 4; i++) code(() => a.login('f@x.io', 'bad password!!'));
  a.login('f@x.io', PW);
  for (let i = 0; i < 4; i++) code(() => a.login('f@x.io', 'bad password!!'));
  assert.strictEqual(code(() => a.login('f@x.io', PW)), 'NO_ERROR');
});

test('sessions expire after 24h and logout ends them', () => {
  const now = clock();
  const a = createAuth({ now });
  a.register('g@x.io', PW);
  const s1 = a.login('g@x.io', PW);
  assert.strictEqual(s1.expiresAt, now() + 24 * 3600 * 1000);
  now.advance(24 * 3600 * 1000 - 1);
  assert.ok(a.authenticate(s1.token));
  now.advance(1);
  assert.strictEqual(a.authenticate(s1.token), null);
  const s2 = a.login('g@x.io', PW);
  a.logout(s2.token);
  assert.strictEqual(a.authenticate(s2.token), null);
  assert.strictEqual(a.authenticate(undefined), null);
});

test('tokens are unique', () => {
  const a = createAuth({ now: clock() });
  a.register('h@x.io', PW);
  const tokens = new Set(Array.from({ length: 20 }, () => a.login('h@x.io', PW).token));
  assert.strictEqual(tokens.size, 20);
});
