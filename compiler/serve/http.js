/**
 * Streamable HTTP front door for `rune serve`.
 *
 *   GET  /health   → { ok, name, version, skills }   (no auth, no skill data)
 *   POST /mcp      → MCP Streamable HTTP (stateless; bearer key required)
 *   GET/DELETE /mcp → 405 (stateless server has no sessions / SSE stream)
 *
 * Guards: bearer key (constant-time), per-IP rate limit, separate limit on
 * failed auth, 1 MB request body cap. No shell execution happens here.
 */

import './polyfill.js';
import http from 'node:http';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { extractKey, verifyKey } from './auth.js';

export const DEFAULT_BODY_LIMIT = 1024 * 1024;

/** Fixed-window per-key counter. */
export function createRateLimiter({ limit, windowMs = 60_000, now = () => Date.now() }) {
  const buckets = new Map();
  return {
    /** @returns {{ ok: boolean, retryAfter: number }} */
    hit(key) {
      const t = now();
      let b = buckets.get(key);
      if (!b || t - b.start >= windowMs) {
        b = { start: t, count: 0 };
        buckets.set(key, b);
      }
      b.count += 1;
      if (buckets.size > 10_000) {
        for (const [k, v] of buckets) if (t - v.start >= windowMs) buckets.delete(k);
      }
      return { ok: b.count <= limit, retryAfter: Math.ceil((b.start + windowMs - t) / 1000) };
    },
  };
}

function sendJson(res, status, body, headers = {}) {
  if (res.headersSent) return;
  res.writeHead(status, { 'content-type': 'application/json', ...headers });
  res.end(JSON.stringify(body));
}

function rpcError(res, status, code, message, headers) {
  sendJson(res, status, { jsonrpc: '2.0', error: { code, message }, id: null }, headers);
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const tooLarge = () => Object.assign(new Error('Request body too large'), { status: 413 });
    const declared = Number(req.headers['content-length']);
    if (Number.isFinite(declared) && declared > limit) {
      req.resume(); // discard
      reject(tooLarge());
      return;
    }
    let size = 0;
    let over = false;
    const chunks = [];
    req.on('data', (c) => {
      if (over) return;
      size += c.length;
      if (size > limit) {
        over = true;
        chunks.length = 0;
        reject(tooLarge());
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!over) resolve(Buffer.concat(chunks).toString('utf-8'));
    });
    req.on('error', reject);
  });
}

/**
 * After an early 413, keep reading just long enough for the client to see the
 * response instead of a reset, with a byte and time cap for abusive streams.
 */
function drainCapped(req, { capBytes = 8 * 1024 * 1024, capMs = 10_000 } = {}) {
  let bytes = 0;
  const done = () => {
    clearTimeout(timer);
    req.off('data', onData);
    req.off('end', done);
    req.off('close', done);
  };
  const onData = (chunk) => {
    bytes += chunk.length;
    if (bytes > capBytes) {
      done();
      req.destroy();
    }
  };
  const timer = setTimeout(() => {
    done();
    req.destroy();
  }, capMs);
  timer.unref?.();
  req.on('data', onData);
  req.once('end', done);
  req.once('close', done);
  req.resume();
}

function headerValue(value) {
  if (Array.isArray(value)) return headerValue(value[0]);
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * Client address for the rate limit.
 * With `--trust-proxy`, prefer `CF-Connecting-IP` (Cloudflare sets it and strips
 * the inbound copy). Otherwise use the last `X-Forwarded-For` hop — the address
 * the trusted proxy appended. The leftmost hop is caller-controlled.
 */
export function clientIp(req, trustProxy) {
  if (trustProxy) {
    const cf = headerValue(req.headers['cf-connecting-ip']);
    if (cf) return cf.split(',')[0].trim();
    const xff = headerValue(req.headers['x-forwarded-for']);
    if (xff) {
      const parts = xff
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (parts.length) return parts[parts.length - 1];
    }
  }
  return req.socket?.remoteAddress || 'unknown';
}

/**
 * @param {{
 *   createServer: () => import('@modelcontextprotocol/server').McpServer,
 *   keyHash: string | (() => string),
 *   info: () => object,
 *   rateLimit?: number,
 *   bodyLimit?: number,
 *   allowQueryKey?: boolean,
 *   trustProxy?: boolean,
 *   log?: (line: string) => void,
 *   pre?: (req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse, url: URL) => (boolean|Promise<boolean>),
 * }} opts
 */
export function createHttpHandler({
  createServer,
  keyHash,
  info,
  rateLimit = 120,
  bodyLimit = DEFAULT_BODY_LIMIT,
  allowQueryKey = false,
  trustProxy = false,
  log = () => {},
  pre,
}) {
  const limiter = createRateLimiter({ limit: rateLimit });
  const authFailLimiter = createRateLimiter({ limit: 10 });
  const mcpHandler = createMcpHandler(() => createServer(), {
    responseMode: 'auto',
    legacy: { enableJsonResponse: true },
  });

  return async function handle(req, res) {
    const url = new URL(req.url || '/', 'http://localhost');
    const ip = clientIp(req, trustProxy);

    if (url.pathname === '/health' && req.method === 'GET') {
      return sendJson(res, 200, { ok: true, ...info() });
    }
    if (pre && (await pre(req, res, url))) return;
    if (url.pathname !== '/mcp') {
      return sendJson(res, 404, { error: 'Not found. The MCP endpoint is /mcp' });
    }

    const rl = limiter.hit(ip);
    if (!rl.ok) {
      return rpcError(res, 429, -32000, 'Rate limit exceeded', { 'retry-after': String(rl.retryAfter) });
    }

    const presented = extractKey(req, { allowQueryKey });
    const expected = typeof keyHash === 'function' ? keyHash() : keyHash;
    if (!verifyKey(presented, expected)) {
      const fl = authFailLimiter.hit(ip);
      log(`auth failed from ${ip}`);
      if (!fl.ok) {
        return rpcError(res, 429, -32000, 'Too many failed auth attempts', { 'retry-after': String(fl.retryAfter) });
      }
      return rpcError(res, 401, -32001, 'Unauthorized: send "Authorization: Bearer <rune serve key>"', {
        'www-authenticate': 'Bearer realm="rune"',
      });
    }

    if (req.method !== 'POST') {
      return rpcError(res, 405, -32000, 'Method not allowed (stateless server: use POST)', { allow: 'POST' });
    }

    let raw;
    try {
      raw = await readBody(req, bodyLimit);
      if (raw) JSON.parse(raw);
    } catch (err) {
      if (err.status === 413) {
        // Drain the in-flight body and keep the connection alive: closing the
        // socket mid-upload makes the client see ECONNRESET instead of the 413.
        drainCapped(req);
        return rpcError(res, 413, -32000, `Request body exceeds ${bodyLimit} bytes`);
      }
      return rpcError(res, 400, -32700, 'Parse error');
    }

    try {
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) {
        if (v === undefined) continue;
        if (Array.isArray(v)) {
          for (const item of v) headers.append(k, item);
        } else {
          headers.set(k, v);
        }
      }
      const webReq = new Request(url.href, {
        method: req.method,
        headers,
        body: raw || undefined,
      });
      const webRes = await mcpHandler.fetch(webReq);
      const resHeaders = {};
      webRes.headers.forEach((v, k) => {
        resHeaders[k] = v;
      });
      const buf = Buffer.from(await webRes.arrayBuffer());
      res.writeHead(webRes.status, resHeaders);
      res.end(buf);
    } catch (err) {
      log(`request error: ${err.message}`);
      rpcError(res, 500, -32603, 'Internal error');
    }
  };
}

/**
 * Start listening. Resolves with the bound address once ready.
 * @returns {Promise<{ server: http.Server, port: number, host: string, close: () => Promise<void> }>}
 */
export function listen(handler, { port = 8787, host = '127.0.0.1' } = {}) {
  const srv = http.createServer((req, res) => {
    handler(req, res).catch(() => rpcError(res, 500, -32603, 'Internal error'));
  });
  srv.headersTimeout = 30_000;
  srv.requestTimeout = 15 * 60_000; // runner calls can take minutes
  return new Promise((resolve, reject) => {
    srv.once('error', reject);
    srv.listen(port, host, () => {
      const addr = srv.address();
      resolve({
        server: srv,
        port: typeof addr === 'object' && addr ? addr.port : port,
        host,
        close: () =>
          new Promise((r) => {
            srv.closeAllConnections?.();
            srv.close(() => r());
          }),
      });
    });
  });
}
