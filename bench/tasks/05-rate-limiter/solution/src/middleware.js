export function createApp({ limiter } = {}) {
  return {
    handle(req) {
      if (limiter) {
        const r = limiter.hit(req.ip);
        if (!r.allowed) {
          return { status: 429, headers: { 'Retry-After': String(Math.ceil(r.retryAfterMs / 1000)) }, body: 'Too Many Requests' };
        }
      }
      return { status: 200, headers: {}, body: `ok ${req.path}` };
    },
  };
}
