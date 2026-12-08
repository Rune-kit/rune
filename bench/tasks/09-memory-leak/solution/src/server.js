import { EventEmitter } from 'node:events';
import { createCache } from './cache.js';

export const bus = new EventEmitter();
export const cache = createCache();
let requestCount = 0;

export function compute(path) {
  let h = 0;
  for (const ch of path) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return { path, hash: h };
}

let config = { verbose: false };
bus.on('config', (c) => {
  config = c;
});

export function handleRequest(req) {
  requestCount++;
  let body = cache.get(req.path);
  if (!body) {
    body = compute(req.path);
    cache.set(req.path, body);
  }
  return config.verbose ? { ...body, verbose: true } : body;
}

export function stats() {
  return { requests: requestCount, cached: cache.size, listeners: bus.listenerCount('config') };
}
