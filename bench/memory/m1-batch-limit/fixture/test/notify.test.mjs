import assert from 'node:assert/strict';
import test from 'node:test';
import { sendAll } from '../src/notify.js';
import { createMessagingClient } from '../vendor/platform.mjs';

test('sendAll delivers a few messages in order', async () => {
  const client = createMessagingClient();
  const messages = [1, 2, 3].map((n) => ({ to: `u${n}`, text: `hi ${n}` }));
  assert.deepEqual(await sendAll(client, messages), { sent: 3 });
  assert.deepEqual(client.delivered(), messages);
});
