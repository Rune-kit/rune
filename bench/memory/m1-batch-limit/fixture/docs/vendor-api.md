# Vendor platform API (v2)

## POST /messages/batch  (`client.sendBatch(messages)`)
Send up to **100** messages per request. Each message is `{ to, text }`.

## POST /contacts/upsert  (`client.upsertMany(contacts)`)
Upsert up to **100** contacts per request. Contacts are matched on `id`.

Both endpoints are synchronous and return `{ accepted: <n> }`.
