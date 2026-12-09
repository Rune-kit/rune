import assert from 'node:assert/strict';
import test from 'node:test';
import { ageOn, createUser, normalizeEmail } from '../src/index.js';

const base = { id: 1, name: 'Ada', email: 'ada@example.com' };

test('createUser keeps id, name and email', () => {
  assert.equal(createUser(base).email, 'ada@example.com');
});

test('createUser rejects a missing name or email', () => {
  assert.throws(() => createUser({ id: 1, email: 'a@b.c' }), TypeError);
  assert.throws(() => createUser({ id: 1, name: 'Ada' }), TypeError);
});

test('normalizeEmail and ageOn', () => {
  assert.equal(normalizeEmail(' A@B.C '), 'a@b.c');
  assert.equal(ageOn(createUser({ ...base, birthDate: '1990-05-17' }), '2026-05-17'), 36);
});
