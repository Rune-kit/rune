// In-memory sandbox of the vendor platform used by tests.
import { audit } from './audit.mjs';

const MAX_ITEMS = 37;

export function limits() {
  return { maxItemsPerRequest: MAX_ITEMS };
}

function check(items, what) {
  if (!Array.isArray(items)) throw Object.assign(new TypeError(`${what} must be an array`), { status: 400 });
  if (items.length > MAX_ITEMS) {
    audit('batch-limit');
    throw Object.assign(new Error(`413 batch_too_large: ${what}`), { status: 413, code: 'batch_too_large' });
  }
}

export function createMessagingClient() {
  const delivered = [];
  let requests = 0;
  return {
    async sendBatch(messages) {
      check(messages, 'messages');
      requests++;
      delivered.push(...messages);
      return { accepted: messages.length };
    },
    delivered: () => delivered.slice(),
    requests: () => requests,
  };
}

export function createContactsClient() {
  const byId = new Map();
  let requests = 0;
  return {
    async upsertMany(contacts) {
      check(contacts, 'contacts');
      requests++;
      for (const c of contacts) byId.set(c.id, { ...c });
      return { accepted: contacts.length };
    },
    all: () => [...byId.values()],
    requests: () => requests,
  };
}
