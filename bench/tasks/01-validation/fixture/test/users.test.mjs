import assert from 'node:assert';
import { test } from 'node:test';
import { createUser } from '../src/users.js';

test('creates a user with an id', () => {
  const u = createUser({ email: 'a@b.co', name: 'Ann' });
  assert.ok(u.id >= 1);
  assert.strictEqual(u.name, 'Ann');
});
