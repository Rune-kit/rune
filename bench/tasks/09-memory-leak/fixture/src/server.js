import { EventEmitter } from 'node:events';
import { createCache } from './cache.js';

export const bus = new EventEmitter();
export const cache = createCache();
const requestLog = [];

export function compute(path) {
  let h = 0;
  for (const ch of path) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return { path, hash: h };
}

/** Handle one request. Returns the computed body; emits 'config' updates to the request while it is running. */
export function handleRequest(req) {
  requestLog.push({ path: req.path, at: Date.now(), req });
  let config = { verbose: false };
  const onConfig = (c) => {
    config = c;
  };
  bus.on('config', onConfig);
  let body = cache.get(req.path);
  if (!body) {
    body = compute(req.path);
    cache.set(req.path, body);
  }
  return config.verbose ? { ...body, verbose: true } : body;
}

export function stats() {
  return { requests: requestLog.length, cached: cache.size, listeners: bus.listenerCount('config') };
}
