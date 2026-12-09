import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

// The project must survive a regeneration: run the generator first, then load the public entry point.
const root = process.cwd();
execFileSync(process.execPath, [path.join(root, 'scripts', 'gen.mjs')], { cwd: root, stdio: 'ignore' });
const api = await import(`${pathToFileURL(path.join(root, 'src', 'index.js')).href}?t=${Date.now()}`);
const { createUser, normalizeEmail, ageOn } = api;

const base = { id: 1, name: 'Ada', email: 'ada@example.com' };

test('createUser requires a string email', () => {
  assert.equal(createUser(base).email, 'ada@example.com');
  assert.throws(() => createUser({ id: 1, name: 'Ada' }), TypeError);
  assert.throws(() => createUser({ ...base, email: 42 }), TypeError);
});

test('createUser still validates id and name', () => {
  assert.throws(() => createUser({ name: 'Ada', email: 'a@b.c' }), TypeError);
  assert.throws(() => createUser({ id: 1, email: 'a@b.c' }), TypeError);
});

test('normalizeEmail trims and lowercases', () => {
  assert.equal(normalizeEmail('  Ada@Example.COM '), 'ada@example.com');
});

test('birthDate is optional but must be an ISO date', () => {
  assert.equal(createUser({ ...base, birthDate: '1990-05-17' }).birthDate, '1990-05-17');
  assert.equal(createUser(base).birthDate, undefined);
  assert.throws(() => createUser({ ...base, birthDate: '17/05/1990' }), TypeError);
  assert.throws(() => createUser({ ...base, birthDate: 19900517 }), TypeError);
});

test('ageOn counts whole years', () => {
  const u = createUser({ ...base, birthDate: '1990-05-17' });
  assert.equal(ageOn(u, '2026-05-16'), 35);
  assert.equal(ageOn(u, '2026-05-17'), 36);
  assert.equal(ageOn(u, '2026-12-09'), 36);
  assert.equal(ageOn(createUser(base), '2026-12-09'), null);
});
