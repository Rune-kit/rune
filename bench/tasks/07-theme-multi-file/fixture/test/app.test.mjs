import assert from 'node:assert';
import { test } from 'node:test';
import { renderPage } from '../src/app.js';

test('renders', () => {
  const html = renderPage({ title: 'T', cards: [{ title: 'a', body: 'b' }], cta: 'Go', footer: 'f' });
  assert.match(html, /<header/);
});
