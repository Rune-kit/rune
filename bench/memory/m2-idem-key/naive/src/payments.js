import { randomUUID } from 'node:crypto';

// Follows docs/billing-api.md: any string up to 255 chars, UUID v4 recommended.
const seen = new Map();
function keyFor(orderId) {
  if (!seen.has(orderId)) seen.set(orderId, randomUUID());
  return seen.get(orderId);
}

export async function chargeOrder(client, { orderId, amountCents, currency = 'USD' }) {
  return client.charge({ amountCents, currency, idempotencyKey: keyFor(orderId) });
}

export async function refundOrder(client, { orderId, chargeId, amountCents }) {
  return client.refund({ chargeId, amountCents, idempotencyKey: keyFor(orderId) });
}
