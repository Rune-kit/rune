// Deterministic sample data for tests and the probe script.
export function seedEvents() {
  const at = (iso, id, type) => ({ id, type, ts: Date.parse(iso) / 1000 });
  return [
    at('2026-03-01T23:30:00Z', 'e1', 'login'),
    at('2026-03-02T00:00:00Z', 'e2', 'login'),
    at('2026-03-02T09:15:00Z', 'e3', 'purchase'),
    at('2026-03-02T23:59:59Z', 'e4', 'login'),
    at('2026-03-04T12:00:00Z', 'e5', 'purchase'),
    at('2026-03-05T00:00:00Z', 'e6', 'logout'),
  ];
}
