// Posts: { id: number, createdAt: number (ms), title: string }
export function createStore(posts = []) {
  const rows = posts.map((p) => ({ ...p }));
  return {
    all() {
      return rows.map((p) => ({ ...p }));
    },
    insert(post) {
      rows.push({ ...post });
    },
  };
}
