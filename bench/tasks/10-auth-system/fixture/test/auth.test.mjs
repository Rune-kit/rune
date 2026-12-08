import assert from 'node:assert';
import { test } from 'node:test';
import { createAuth } from '../src/auth.js';

test('unknown token is not authenticated', () => {
  assert.strictEqual(createAuth().authenticate('nope'), null);
});
