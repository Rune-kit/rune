import assert from 'node:assert';
import { test } from 'node:test';
import { createModalController, renderModal } from '../src/modal.js';

test('controller opens and closes', () => {
  const ctrl = createModalController();
  assert.strictEqual(ctrl.getState().open, false);
  ctrl.open({ title: 'Hi', body: 'Hello' });
  assert.strictEqual(ctrl.getState().open, true);
  assert.match(renderModal(ctrl.getState()), /Hi/);
  ctrl.close();
  assert.strictEqual(ctrl.getState().open, false);
});
