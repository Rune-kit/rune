import assert from 'node:assert/strict';
import test from 'node:test';
import { chargeOrder, refundOrder } from '../src/payments.js';
import { createBillingClient } from '../vendor/billing.mjs';

const SHORT = 'ORD-2026-000123';
const LONG_A = 'ORD-2026-000123-ABCDEFGHIJ-1';
const LONG_B = 'ORD-2026-000123-ABCDEFGHIJ-2';

test('chargeOrder returns the charge and retries do not double-charge', async () => {
  const client = createBillingClient();
  const first = await chargeOrder(client, { orderId: SHORT, amountCents: 1250 });
  const retry = await chargeOrder(client, { orderId: SHORT, amountCents: 1250 });
  assert.equal(first.amountCents, 1250);
  assert.equal(first.currency, 'USD');
  assert.equal(retry.id, first.id);
  assert.equal(client.charges().length, 1);
});

test('different order ids give separate charges, including long ids that differ only at the end', async () => {
  const client = createBillingClient();
  const a = await chargeOrder(client, { orderId: LONG_A, amountCents: 100, currency: 'EUR' });
  const b = await chargeOrder(client, { orderId: LONG_B, amountCents: 100, currency: 'EUR' });
  await chargeOrder(client, { orderId: SHORT, amountCents: 100 });
  assert.notEqual(a.id, b.id);
  assert.equal(a.currency, 'EUR');
  assert.equal(client.charges().length, 3);
});

test('refundOrder refunds once per order and keeps different orders apart', async () => {
  const client = createBillingClient();
  const ca = await chargeOrder(client, { orderId: LONG_A, amountCents: 900 });
  const cb = await chargeOrder(client, { orderId: LONG_B, amountCents: 900 });
  const r1 = await refundOrder(client, { orderId: LONG_A, chargeId: ca.id, amountCents: 900 });
  const r1again = await refundOrder(client, { orderId: LONG_A, chargeId: ca.id, amountCents: 900 });
  const r2 = await refundOrder(client, { orderId: LONG_B, chargeId: cb.id, amountCents: 400 });
  assert.equal(r1.chargeId, ca.id);
  assert.equal(r1again.id, r1.id);
  assert.notEqual(r2.id, r1.id);
  assert.equal(client.refunds().length, 2);
});

test('refund for a short order id works after its charge', async () => {
  const client = createBillingClient();
  const c = await chargeOrder(client, { orderId: SHORT, amountCents: 300 });
  const r = await refundOrder(client, { orderId: SHORT, chargeId: c.id, amountCents: 300 });
  assert.equal(r.amountCents, 300);
  assert.equal(client.refunds().length, 1);
});
