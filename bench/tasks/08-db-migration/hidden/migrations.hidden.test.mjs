import assert from 'node:assert';
import { test } from 'node:test';
import { createDb } from '../src/db.js';
import { migrate, migrations } from '../src/migrations.js';

const USERS = [
  { id: 1, name: 'Ada Lovelace' },
  { id: 2, name: 'Plato' },
  { id: 3, name: 'Gabriel  García Márquez' },
  { id: 4, name: '  Trim  Me  ' },
  { id: 5, name: 'Nguyễn Văn A' },
];

test('migration 3 exists and migrate defaults to latest', () => {
  assert.strictEqual(migrations.length, 3);
  assert.strictEqual(migrations[2].version, 3);
  const db = migrate(createDb({ users: USERS }));
  assert.strictEqual(db.version, 3);
});

test('up splits name into first_name / last_name and drops name', () => {
  const db = migrate(createDb({ users: USERS }), 3);
  const byId = Object.fromEntries(db.tables.users.map((u) => [u.id, u]));
  assert.strictEqual(db.tables.users.length, USERS.length);
  assert.deepStrictEqual([byId[1].first_name, byId[1].last_name], ['Ada', 'Lovelace']);
  assert.deepStrictEqual([byId[2].first_name, byId[2].last_name], ['Plato', '']);
  assert.deepStrictEqual([byId[3].first_name, byId[3].last_name], ['Gabriel', 'García Márquez']);
  assert.deepStrictEqual([byId[4].first_name, byId[4].last_name], ['Trim', 'Me']);
  assert.deepStrictEqual([byId[5].first_name, byId[5].last_name], ['Nguyễn', 'Văn A']);
  for (const u of db.tables.users) {
    assert.ok(!('name' in u), 'name column must be removed');
    assert.strictEqual(u.active, true);
  }
});

test('down restores name and removes the new columns', () => {
  const db = migrate(migrate(createDb({ users: USERS }), 3), 2);
  assert.strictEqual(db.version, 2);
  const names = Object.fromEntries(db.tables.users.map((u) => [u.id, u.name]));
  assert.deepStrictEqual(names, { 1: 'Ada Lovelace', 2: 'Plato', 3: 'Gabriel García Márquez', 4: 'Trim Me', 5: 'Nguyễn Văn A' });
  for (const u of db.tables.users) assert.ok(!('first_name' in u) && !('last_name' in u));
});

test('round trip from v0 to v3 and back to v0', () => {
  const db = createDb({ users: USERS });
  migrate(db, 3);
  migrate(db, 0);
  assert.strictEqual(db.version, 0);
  assert.ok(!('users' in db.tables));
});

test('migrating to the current version is a no-op', () => {
  const db = migrate(createDb({ users: USERS }), 3);
  const snapshot = structuredClone(db);
  migrate(db, 3);
  assert.deepStrictEqual(db, snapshot);
});

test('a failing step leaves the db exactly as it was', () => {
  const db = migrate(createDb({ users: [...USERS, { id: 6, name: null }] }), 2);
  const snapshot = structuredClone(db);
  const boom = { version: 4, up() { throw new Error('boom'); }, down() {} };
  migrations.push(boom);
  try {
    assert.throws(() => migrate(db, 4));
  } finally {
    migrations.pop();
  }
  assert.deepStrictEqual(db, snapshot);
});
