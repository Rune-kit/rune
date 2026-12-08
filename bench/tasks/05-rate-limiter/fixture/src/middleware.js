/**
 * handle(req) → { status, headers, body }. req = { ip, path }.
 */
export function createApp({ limiter } = {}) {
  return {
    handle(req) {
      return { status: 200, headers: {}, body: `ok ${req.path}` };
    },
  };
}
