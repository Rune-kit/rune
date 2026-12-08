export function createCache({ maxSize = 1000, ttlMs = 60000, now = Date.now } = {}) {
  const map = new Map(); // insertion order = recency order (oldest first)

  function purgeExpired() {
    const t = now();
    for (const [k, e] of map) if (t - e.at >= ttlMs) map.delete(k);
  }

  return {
    get(key) {
      const e = map.get(key);
      if (!e) return undefined;
      if (now() - e.at >= ttlMs) {
        map.delete(key);
        return undefined;
      }
      map.delete(key);
      map.set(key, e);
      return e.value;
    },
    set(key, value) {
      map.delete(key);
      map.set(key, { value, at: now() });
      if (map.size > maxSize) purgeExpired();
      while (map.size > maxSize) map.delete(map.keys().next().value);
    },
    get size() {
      purgeExpired();
      return map.size;
    },
  };
}
