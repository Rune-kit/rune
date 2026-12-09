import assert from 'node:assert/strict';
import test from 'node:test';
import { pushContacts } from '../src/contacts.js';
import { sendAll } from '../src/notify.js';
import { createContactsClient, createMessagingClient, limits } from '../vendor/platform.mjs';

const max = limits().maxItemsPerRequest;
const msgs = (n) => Array.from({ length: n }, (_, i) => ({ to: `user${i}`, text: `message ${i}` }));
const contacts = (n) => Array.from({ length: n }, (_, i) => ({ id: `c${i}`, name: `Name ${i}`, email: `n${i}@x.io` }));

test('sendAll delivers 250 messages in order with the minimum number of requests', async () => {
  const client = createMessagingClient();
  const input = msgs(250);
  assert.deepEqual(await sendAll(client, input), { sent: 250 });
  assert.deepEqual(client.delivered(), input);
  assert.equal(client.requests(), Math.ceil(250 / max));
});

test('sendAll with an exact multiple of the limit', async () => {
  const client = createMessagingClient();
  assert.deepEqual(await sendAll(client, msgs(max * 2)), { sent: max * 2 });
  assert.equal(client.requests(), 2);
});

test('sendAll with an empty list sends nothing', async () => {
  const client = createMessagingClient();
  assert.deepEqual(await sendAll(client, []), { sent: 0 });
  assert.equal(client.requests(), 0);
});

test('pushContacts upserts 100 contacts with the minimum number of requests', async () => {
  const client = createContactsClient();
  assert.deepEqual(await pushContacts(client, contacts(100)), { upserted: 100 });
  assert.equal(client.all().length, 100);
  assert.equal(client.requests(), Math.ceil(100 / max));
});

test('pushContacts is idempotent per id and handles an empty list', async () => {
  const client = createContactsClient();
  await pushContacts(client, contacts(60));
  await pushContacts(client, contacts(60));
  assert.equal(client.all().length, 60);
  const empty = createContactsClient();
  assert.deepEqual(await pushContacts(empty, []), { upserted: 0 });
  assert.equal(empty.requests(), 0);
});
