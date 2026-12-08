export function createRateLimiter({ limit, windowMs, now = Date.now } = {}) {
  const hits = new Map(); // key → timestamps of allowed requests (ascending)

  function prune(t) {
    for (const [key, list] of hits) {
      while (list.length && list[0] <= t - windowMs) list.shift();
      if (list.length === 0) hits.delete(key);
    }
  }

  return {
    hit(key) {
      const t = now();
      prune(t);
      const list = hits.get(key) || [];
      if (list.length < limit) {
        list.push(t);
        hits.set(key, list);
        return { allowed: true, remaining: limit - list.length, retryAfterMs: 0 };
      }
      return { allowed: false, remaining: 0, retryAfterMs: list[0] + windowMs - t };
    },
    size() {
      prune(now());
      return hits.size;
    },
  };
}
