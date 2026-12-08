import assert from 'node:assert';
import { test } from 'node:test';
import { listPosts } from '../src/posts.js';
import { createStore } from '../src/store.js';

test('returns newest first', () => {
  const store = createStore([
    { id: 1, createdAt: 1, title: 'a' },
    { id: 2, createdAt: 2, title: 'b' },
  ]);
  assert.strictEqual(listPosts(store).items[0].id, 2);
});
