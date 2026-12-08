import assert from 'node:assert';
import { test } from 'node:test';
import { createDb } from '../src/db.js';
import { migrate } from '../src/migrations.js';

test('migrates to v2', () => {
  const db = migrate(createDb({ users: [{ id: 1, name: 'A B' }] }), 2);
  assert.strictEqual(db.version, 2);
  assert.strictEqual(db.tables.users[0].active, true);
});
