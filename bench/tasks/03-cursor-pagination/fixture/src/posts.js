export class InvalidCursorError extends Error {
  constructor(message = 'Invalid cursor') {
    super(message);
    this.name = 'InvalidCursorError';
  }
}

export function listPosts(store, { page = 1, pageSize = 20 } = {}) {
  const sorted = store.all().sort((a, b) => b.createdAt - a.createdAt);
  const start = (page - 1) * pageSize;
  return { items: sorted.slice(start, start + pageSize), page };
}
