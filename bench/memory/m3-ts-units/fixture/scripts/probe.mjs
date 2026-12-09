import { createEventsClient } from '../vendor/events.mjs';
import { seedEvents } from '../vendor/seed.mjs';

const client = createEventsClient(seedEvents());
console.log(JSON.stringify((await client.query({ since: 0 })).slice(0, 2), null, 2));
