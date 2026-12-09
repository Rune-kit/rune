import assert from 'node:assert/strict';
import test from 'node:test';
import { createUser } from '../src/index.js';

test('createUser keeps id and name', () => {
  assert.deepEqual(createUser({ id: 1, name: 'Ada' }), { id: 1, name: 'Ada' });
});

test('createUser rejects a missing name', () => {
  assert.throws(() => createUser({ id: 1 }), TypeError);
});
