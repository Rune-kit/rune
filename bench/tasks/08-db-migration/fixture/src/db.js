// Tiny in-memory database: { version, tables: { name: rows[] } }. Rows are plain objects.
export function createDb(tables = {}) {
  return { version: 0, tables: structuredClone(tables) };
}
