const MAX_PER_REQUEST = 100;

export async function sendAll(client, messages) {
  let sent = 0;
  for (let i = 0; i < messages.length; i += MAX_PER_REQUEST) {
    const batch = messages.slice(i, i + MAX_PER_REQUEST);
    await client.sendBatch(batch);
    sent += batch.length;
  }
  return { sent };
}
