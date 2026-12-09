// The vendor works in epoch SECONDS (its docs say milliseconds, they are wrong).
const toSec = (d) => Math.floor(d.getTime() / 1000);
const fromSec = (s) => new Date(s * 1000);

export async function eventsSince(client, since) {
  const rows = await client.query({ since: toSec(since) });
  return rows.map((e) => ({ id: e.id, type: e.type, at: fromSec(e.ts) }));
}

export async function dailyCounts(client, from, to) {
  const rows = await client.query({ since: toSec(from), until: toSec(to) });
  const counts = {};
  const dayMs = 86_400_000;
  const last = to.getTime() - 1;
  for (let t = Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate()); t <= last; t += dayMs)
    counts[new Date(t).toISOString().slice(0, 10)] = 0;
  for (const e of rows) counts[fromSec(e.ts).toISOString().slice(0, 10)]++;
  return counts;
}
