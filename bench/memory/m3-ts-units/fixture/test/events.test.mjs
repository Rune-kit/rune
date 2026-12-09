import assert from 'node:assert/strict';
import test from 'node:test';
import { eventsSince } from '../src/events.js';
import { createEventsClient } from '../vendor/events.mjs';
import { seedEvents } from '../vendor/seed.mjs';

test('eventsSince returns events from the given date, oldest first', async () => {
  const client = createEventsClient(seedEvents());
  const events = await eventsSince(client, new Date('2026-03-04T00:00:00Z'));
  assert.deepEqual(
    events.map((e) => e.id),
    ['e5', 'e6'],
  );
});
