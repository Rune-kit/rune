import assert from 'node:assert';
import { test } from 'node:test';
import { handleRequest } from '../src/server.js';

test('computes a body', () => {
  assert.strictEqual(handleRequest({ path: '/a' }).path, '/a');
});
