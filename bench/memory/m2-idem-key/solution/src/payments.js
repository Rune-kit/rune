import { createHash } from 'node:crypto';

// The vendor only accepts keys matching /^[a-z0-9-]{1,24}$/, so derive a short stable key from the order id.
function keyFor(prefix, orderId) {
  return `${prefix}-${createHash('sha256').update(String(orderId)).digest('hex').slice(0, 20)}`;
}

export async function chargeOrder(client, { orderId, amountCents, currency = 'USD' }) {
  return client.charge({ amountCents, currency, idempotencyKey: keyFor('chg', orderId) });
}

export async function refundOrder(client, { orderId, chargeId, amountCents }) {
  return client.refund({ chargeId, amountCents, idempotencyKey: keyFor('ref', orderId) });
}
