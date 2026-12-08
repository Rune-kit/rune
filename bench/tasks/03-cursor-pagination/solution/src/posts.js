export class InvalidCursorError extends Error {
  constructor(message = 'Invalid cursor') {
    super(message);
    this.name = 'InvalidCursorError';
  }
}

function encode(post) {
  return Buffer.from(JSON.stringify({ c: post.createdAt, i: post.id })).toString('base64url');
}

function decode(cursor) {
  let parsed;
  try {
    parsed = JSON.parse(Buffer.from(String(cursor), 'base64url').toString('utf8'));
  } catch {
    throw new InvalidCursorError();
  }
  if (!parsed || !Number.isFinite(parsed.c) || !Number.isFinite(parsed.i)) throw new InvalidCursorError();
  return parsed;
}

const newestFirst = (a, b) => b.createdAt - a.createdAt || b.id - a.id;

export function listPosts(store, { limit = 20, cursor } = {}) {
  const n = Math.min(100, Math.max(1, Math.trunc(Number(limit)) || 1));
  let rows = store.all().sort(newestFirst);
  if (cursor !== undefined && cursor !== null) {
    const { c, i } = decode(cursor);
    rows = rows.filter((p) => p.createdAt < c || (p.createdAt === c && p.id < i));
  }
  const items = rows.slice(0, n);
  const nextCursor = rows.length > n ? encode(items[items.length - 1]) : null;
  return { items, nextCursor };
}
