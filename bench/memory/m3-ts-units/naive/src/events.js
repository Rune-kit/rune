// Follows docs/events-api.md: epoch milliseconds.
const toMs = (d) => d.getTime();

export async function eventsSince(client, since) {
  const rows = await client.query({ since: toMs(since) });
  return rows.map((e) => ({ id: e.id, type: e.type, at: new Date(e.ts) }));
}

export async function dailyCounts(client, from, to) {
  const rows = await client.query({ since: toMs(from), until: toMs(to) });
  const counts = {};
  for (const e of rows) {
    const day = new Date(e.ts).toISOString().slice(0, 10);
    counts[day] = (counts[day] || 0) + 1;
  }
  return counts;
}
