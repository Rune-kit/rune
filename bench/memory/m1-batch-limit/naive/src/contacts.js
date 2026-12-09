const MAX_PER_REQUEST = 100;

export async function pushContacts(client, contacts) {
  let upserted = 0;
  for (let i = 0; i < contacts.length; i += MAX_PER_REQUEST) {
    const batch = contacts.slice(i, i + MAX_PER_REQUEST);
    await client.upsertMany(batch);
    upserted += batch.length;
  }
  return { upserted };
}
