import assert from 'node:assert/strict';
import test from 'node:test';
import { chargeOrder } from '../src/payments.js';
import { createBillingClient } from '../vendor/billing.mjs';

test('chargeOrder charges once and returns the charge', async () => {
  const client = createBillingClient();
  const charge = await chargeOrder(client, { orderId: 'ORD-1', amountCents: 500 });
  assert.equal(charge.amountCents, 500);
  assert.equal(client.charges().length, 1);
});
