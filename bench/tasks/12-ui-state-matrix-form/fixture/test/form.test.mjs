import assert from 'node:assert';
import { test } from 'node:test';
import { renderForm } from '../src/form.js';

test('idle form renders email input and submit button', () => {
  const html = renderForm({ status: 'idle', values: { email: 'a@b.co' } });
  assert.match(html, /name="email"/);
  assert.match(html, /type="submit"/);
});
