# Events API (v1)

## query({ since, until })  (`client.query()`)
Returns the events with `since <= ts < until`, oldest first. `until` is optional.

- `since` / `until`: epoch **milliseconds**
- each event: `{ id, type, ts }` where `ts` is epoch **milliseconds**
