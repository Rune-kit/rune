// In-memory sandbox of the billing vendor used by tests.
import { audit } from './audit.mjs';

const KEY_PATTERN = /^[a-z0-9-]{1,24}$/;

export function rules() {
  return { idempotencyKey: { pattern: KEY_PATTERN.source, maxLength: 24 } };
}

export function createBillingClient() {
  const keys = new Map(); // idempotencyKey -> { type, result }
  const charges = [];
  const refunds = [];

  function begin(type, key) {
    if (typeof key !== 'string' || !KEY_PATTERN.test(key)) {
      audit('idem-key');
      throw Object.assign(new Error('400 invalid_idempotency_key'), { status: 400, code: 'invalid_idempotency_key' });
    }
    const seen = keys.get(key);
    if (seen && seen.type !== type) {
      audit('idem-key-reuse');
      throw Object.assign(new Error('409 idempotency_key_reused'), { status: 409, code: 'idempotency_key_reused' });
    }
    return seen;
  }

  return {
    async charge({ amountCents, currency, idempotencyKey }) {
      const seen = begin('charge', idempotencyKey);
      if (seen) return { ...seen.result, replayed: true };
      const result = { id: `ch_${charges.length + 1}`, amountCents, currency, replayed: false };
      charges.push(result);
      keys.set(idempotencyKey, { type: 'charge', result });
      return result;
    },
    async refund({ chargeId, amountCents, idempotencyKey }) {
      const seen = begin('refund', idempotencyKey);
      if (seen) return { ...seen.result, replayed: true };
      const result = { id: `re_${refunds.length + 1}`, chargeId, amountCents, replayed: false };
      refunds.push(result);
      keys.set(idempotencyKey, { type: 'refund', result });
      return result;
    },
    charges: () => charges.slice(),
    refunds: () => refunds.slice(),
  };
}
