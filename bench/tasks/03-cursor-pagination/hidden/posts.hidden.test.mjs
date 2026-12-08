import assert from 'node:assert';
import { test } from 'node:test';
import { InvalidCursorError, listPosts } from '../src/posts.js';
import { createStore } from '../src/store.js';

function seed(n) {
  // Many identical timestamps to force tie-breaking.
  return createStore(Array.from({ length: n }, (_, i) => ({ id: i + 1, createdAt: 1000 + Math.floor(i / 7), title: `p${i + 1}` })));
}

function drain(store, limit, onPage) {
  const seen = [];
  let cursor;
  for (let guard = 0; guard < 1000; guard++) {
    const { items, nextCursor } = listPosts(store, { limit, cursor });
    seen.push(...items.map((p) => p.id));
    if (onPage) onPage(guard);
    if (!nextCursor) return seen;
    assert.strictEqual(typeof nextCursor, 'string');
    cursor = nextCursor;
  }
  assert.fail('pagination did not terminate');
}

test('returns every post exactly once in newest-first, id-desc order', () => {
  const store = seed(53);
  const ids = drain(store, 10);
  const expected = store
    .all()
    .sort((a, b) => b.createdAt - a.createdAt || b.id - a.id)
    .map((p) => p.id);
  assert.deepStrictEqual(ids, expected);
});

test('inserting newer posts while paging causes no duplicates or skips', () => {
  const store = seed(40);
  const before = new Set(store.all().map((p) => p.id));
  const ids = drain(store, 7, (i) => store.insert({ id: 500 + i, createdAt: 99999 + i, title: 'new' }));
  assert.strictEqual(new Set(ids).size, ids.length, 'duplicates returned');
  for (const id of before) assert.ok(ids.includes(id), `post ${id} skipped`);
});

test('last page has nextCursor null; empty store too', () => {
  assert.deepStrictEqual(listPosts(createStore([]), { limit: 5 }), { items: [], nextCursor: null });
  const r = listPosts(seed(3), { limit: 10 });
  assert.strictEqual(r.items.length, 3);
  assert.strictEqual(r.nextCursor, null);
});

test('default limit is 20 and limit is clamped to 1..100', () => {
  const store = seed(250);
  assert.strictEqual(listPosts(store).items.length, 20);
  assert.strictEqual(listPosts(store, { limit: 1000 }).items.length, 100);
  assert.strictEqual(listPosts(store, { limit: 0 }).items.length, 1);
  assert.strictEqual(listPosts(store, { limit: -5 }).items.length, 1);
});

test('malformed cursors throw InvalidCursorError', () => {
  const store = seed(30);
  for (const cursor of ['garbage', '%%%', 'eyJ4IjoxfQ', '12345']) {
    assert.throws(() => listPosts(store, { cursor }), InvalidCursorError, `cursor ${cursor}`);
  }
});
