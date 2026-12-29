import assert from 'node:assert';
import { test } from 'node:test';
import { createModalController, renderModal } from '../src/modal.js';

test('closed modal renders empty string', () => {
  assert.strictEqual(renderModal({ open: false, title: 'T', body: 'B' }), '');
});

test('open modal has dialog ARIA attributes and matching labelledby', () => {
  const html = renderModal({ open: true, title: 'Confirm', body: 'Proceed?' });
  assert.match(html, /role="dialog"/);
  assert.match(html, /aria-modal="true"/);
  const m = html.match(/aria-labelledby="([^"]+)"/);
  assert.ok(m, 'expected aria-labelledby');
  assert.ok(html.includes(`id="${m[1]}"`), 'expected title element with matching id');
  assert.match(html, /<button[^>]*type="button"[^>]*aria-label="Close dialog"/);
});

test('escapes HTML in title and body', () => {
  const html = renderModal({ open: true, title: '<script>x</script>', body: 'a & "b"' });
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(html.includes('a &amp; &quot;b&quot;'));
});

test('Escape closes modal and Tab/Shift+Tab wrap focusIndex', () => {
  const ctrl = createModalController({ focusableCount: 3 });
  ctrl.open({ title: 'T', body: 'B' });
  ctrl.handleKeydown('Tab');
  assert.strictEqual(ctrl.getState().focusIndex, 1);
  ctrl.handleKeydown('Tab');
  assert.strictEqual(ctrl.getState().focusIndex, 2);
  ctrl.handleKeydown('Tab');
  assert.strictEqual(ctrl.getState().focusIndex, 0);
  ctrl.handleKeydown('Shift+Tab');
  assert.strictEqual(ctrl.getState().focusIndex, 2);
  ctrl.handleKeydown('Escape');
  assert.strictEqual(ctrl.getState().open, false);
});
