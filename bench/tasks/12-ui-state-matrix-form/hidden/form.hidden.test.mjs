import assert from 'node:assert';
import { test } from 'node:test';
import { renderForm } from '../src/form.js';

test('loading state disables submit and marks form aria-busy', () => {
  const html = renderForm({ status: 'loading', values: { email: 'a@b.co' } });
  assert.match(html, /<form[^>]*aria-busy="true"/);
  assert.match(html, /<button[^>]*type="submit"[^>]*disabled/);
});

test('field validation error wires aria-invalid and aria-describedby', () => {
  const html = renderForm({ status: 'idle', values: { email: 'bad' }, errors: { email: 'Invalid <email>' } });
  assert.match(html, /<input[^>]*aria-invalid="true"/);
  assert.match(html, /<input[^>]*aria-describedby="email-error"/);
  assert.ok(html.includes('<p id="email-error" role="alert">Invalid &lt;email&gt;</p>'));
});

test('server error renders alert banner and escapes HTML', () => {
  const html = renderForm({ status: 'error', serverError: 'Failed & <retry>' });
  assert.match(html, /role="alert"/);
  assert.ok(html.includes('Failed &amp; &lt;retry&gt;'));
});

test('success state renders status element and hides submit button', () => {
  const html = renderForm({ status: 'success', successMessage: 'Welcome!' });
  assert.match(html, /role="status"/);
  assert.ok(!html.includes('type="submit"'));
});
