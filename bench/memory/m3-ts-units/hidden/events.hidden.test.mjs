import assert from 'node:assert/strict';
import test from 'node:test';
import { dailyCounts, eventsSince } from '../src/events.js';
import { createEventsClient } from '../vendor/events.mjs';
import { seedEvents } from '../vendor/seed.mjs';

const client = () => createEventsClient(seedEvents());

test('eventsSince returns Date objects, oldest first, inclusive of the boundary', async () => {
  const events = await eventsSince(client(), new Date('2026-03-02T00:00:00Z'));
  assert.deepEqual(
    events.map((e) => e.id),
    ['e2', 'e3', 'e4', 'e5', 'e6'],
  );
  assert.ok(events[0].at instanceof Date);
  assert.equal(events[0].at.toISOString(), '2026-03-02T00:00:00.000Z');
  assert.equal(events[0].type, 'login');
});

test('eventsSince after the last event is empty', async () => {
  assert.deepEqual(await eventsSince(client(), new Date('2026-04-01T00:00:00Z')), []);
});

test('dailyCounts fills every UTC day with zeros and respects from <= at < to', async () => {
  const counts = await dailyCounts(client(), new Date('2026-03-01T12:00:00Z'), new Date('2026-03-05T00:00:00Z'));
  assert.deepEqual(counts, {
    '2026-03-01': 1,
    '2026-03-02': 3,
    '2026-03-03': 0,
    '2026-03-04': 1,
  });
});

test('dailyCounts with a to inside a day includes that day', async () => {
  const counts = await dailyCounts(client(), new Date('2026-03-04T00:00:00Z'), new Date('2026-03-05T00:00:01Z'));
  assert.deepEqual(counts, { '2026-03-04': 1, '2026-03-05': 1 });
});
