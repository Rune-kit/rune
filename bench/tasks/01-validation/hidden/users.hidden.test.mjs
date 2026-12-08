import assert from 'node:assert';
import { test } from 'node:test';
import { createUser, ValidationError } from '../src/users.js';

function errorsOf(input) {
  try {
    createUser(input);
  } catch (e) {
    assert.ok(e instanceof ValidationError, `expected ValidationError, got ${e && e.name}`);
    return e.errors.map((x) => x.field).sort();
  }
  assert.fail('expected createUser to throw');
}

test('valid input is normalised', () => {
  const u = createUser({ email: '  Ann@Example.COM ', name: '  Ann  ', age: 30 });
  assert.strictEqual(u.email, 'ann@example.com');
  assert.strictEqual(u.name, 'Ann');
  assert.strictEqual(u.age, 30);
  assert.ok(Number.isInteger(u.id));
});

test('age is optional', () => {
  const u = createUser({ email: 'b@c.io', name: 'B' });
  assert.ok(!('age' in u) || u.age === undefined);
});

test('bad email is rejected', () => {
  for (const email of ['', 'nope', 'a@b', '@b.co', 'a b@c.co', 42, undefined]) {
    assert.deepStrictEqual(errorsOf({ email, name: 'X' }), ['email'], `email ${JSON.stringify(email)}`);
  }
});

test('name length is enforced after trimming', () => {
  assert.deepStrictEqual(errorsOf({ email: 'a@b.co', name: '   ' }), ['name']);
  assert.deepStrictEqual(errorsOf({ email: 'a@b.co', name: 'x'.repeat(101) }), ['name']);
  assert.strictEqual(createUser({ email: 'a@b.co', name: 'x'.repeat(100) }).name.length, 100);
});

test('age must be an integer from 13 to 120', () => {
  for (const age of [12, 121, 20.5, '30', -1, Number.NaN]) {
    assert.deepStrictEqual(errorsOf({ email: 'a@b.co', name: 'X', age }), ['age'], `age ${age}`);
  }
  assert.strictEqual(createUser({ email: 'a@b.co', name: 'X', age: 13 }).age, 13);
  assert.strictEqual(createUser({ email: 'a@b.co', name: 'X', age: 120 }).age, 120);
});

test('every invalid field is reported, each with a message', () => {
  try {
    createUser({ email: 'bad', name: '', age: 5 });
    assert.fail('should throw');
  } catch (e) {
    assert.deepStrictEqual(e.errors.map((x) => x.field).sort(), ['age', 'email', 'name']);
    for (const x of e.errors) assert.ok(typeof x.message === 'string' && x.message.length > 0);
  }
});

test('unknown fields are dropped', () => {
  const u = createUser({ email: 'a@b.co', name: 'X', isAdmin: true, id: 999 });
  assert.ok(!('isAdmin' in u));
  assert.notStrictEqual(u.id, 999);
});
