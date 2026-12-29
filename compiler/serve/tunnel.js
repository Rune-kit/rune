/**
 * EXPERIMENTAL — `rune serve --tunnel`
 *
 * Opens a Cloudflare quick tunnel (`cloudflared tunnel --url …`) or a fixed
 * named tunnel (`cloudflared tunnel run --token …` / `--config …`) to the local
 * server so remote agents get an https URL with no open port and no
 * certificate to manage. Quick-tunnel URLs change on every start; named tunnels
 * keep a fixed hostname (see docs/SERVE.md).
 */

import { spawn } from 'node:child_process';
import path from 'node:path';
import { normalizeHostname, readTunnelToken } from './named-tunnel.js';
import { whichSync } from './runner.js';

const URL_RE = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/i;

/** Default quick-tunnel attempts (first try + retries) when cloudflared exits early. */
export const TUNNEL_ATTEMPTS = 3;
/** Initial backoff between retryable attempts; doubles after each failure. */
export const TUNNEL_BACKOFF_MS = 2_000;

/** Pull the public URL out of cloudflared's log output. */
export function parseTunnelUrl(text) {
  const m = String(text).match(URL_RE);
  return m ? m[0] : null;
}

/**
 * Last useful lines of cloudflared's stderr/stdout (ERR, 1xxx, rate limits).
 * Used in serve.log, setup JSON, and e2e so a bare "exited (1)" is never the only clue.
 */
export function summarizeCloudflaredOutput(text, { max = 240 } = {}) {
  const lines = String(text || '')
    .split(/\r?\n/)
    .map((l) => l.replace(/^\d{4}-\d{2}-\d{2}T\S+\s+/, '').trim())
    .filter(Boolean)
    .filter((l) => !/^INF\s+\|/.test(l));
  const interesting = lines.filter((l) =>
    /ERR|error|failed|rate limit|too many|1\d{3}|refused|unauthorized|quota/i.test(l),
  );
  const pick = (interesting.length ? interesting : lines).slice(-3).join(' | ');
  if (!pick) return '';
  return pick.length > max ? `${pick.slice(0, max - 1)}…` : pick;
}

export function formatCloudflaredExit(code, buf, lastErr) {
  const reason = lastErr || summarizeCloudflaredOutput(buf);
  return `cloudflared exited (${code}) before the tunnel was up${reason ? `: ${reason}` : ''}`;
}

/** Retryable: process exited early or never printed a URL. Not retryable: missing binary, edge never connected (http2 fallback already tried). */
export function isRetryableTunnelError(err) {
  const m = String(err?.message || err);
  if (/cloudflared` not found|not installed and --no-download|No cloudflared build/i.test(m)) return false;
  if (/never connected/i.test(m)) return false;
  if (/token file not found|token file is empty|Invalid --hostname/i.test(m)) return false;
  return /exited \(\d+\) before the tunnel was up|did not report a tunnel URL/i.test(m);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Find cloudflared: PATH first, then the user-space copy `rune serve setup`
 * downloads to ~/.rune/bin (resolved from the env's HOME/USERPROFILE).
 */
export function findCloudflared(env = process.env, command = 'cloudflared') {
  const onPath = whichSync(command, env.PATH || '');
  if (onPath) return onPath;
  const home = env.HOME || env.USERPROFILE;
  if (!home || path.isAbsolute(command)) return null;
  const exe = process.platform === 'win32' ? `${command}.exe` : command;
  return whichSync(path.join(home, '.rune', 'bin', exe));
}

export async function startTunnel(opts) {
  const attempts = Math.max(1, opts.attempts ?? TUNNEL_ATTEMPTS);
  const backoffMs = opts.backoffMs ?? TUNNEL_BACKOFF_MS;
  const log = opts.log;
  let lastErr;
  for (let i = 0; i < attempts; i++) {
    try {
      return await startTunnelOnce(opts);
    } catch (err) {
      lastErr = err;
      // QUIC (UDP 7844) is often blocked on VPS / office networks; HTTP/2 over TCP 443 usually is not.
      if (!opts.args && /never connected/.test(err.message)) {
        try {
          return await startTunnelOnce({ ...opts, protocol: 'http2' });
        } catch (err2) {
          lastErr = err2;
        }
      }
      if (!isRetryableTunnelError(lastErr) || i === attempts - 1) throw lastErr;
      const wait = backoffMs * 2 ** i;
      log?.(`${lastErr.message}. Retrying in ${Math.round(wait / 100) / 10}s (attempt ${i + 2}/${attempts})…`);
      await sleep(wait);
    }
  }
  throw lastErr;
}

/**
 * Start a Cloudflare named tunnel (`cloudflared tunnel run --token …` or `--config …`)
 * with `windowsHide: true`. Resolves once `cloudflared` registers an edge connection.
 */
export async function startNamedTunnel(opts) {
  const host = normalizeHostname(opts.hostname);
  const attempts = Math.max(1, opts.attempts ?? TUNNEL_ATTEMPTS);
  const backoffMs = opts.backoffMs ?? TUNNEL_BACKOFF_MS;
  const log = opts.log;
  let lastErr;
  for (let i = 0; i < attempts; i++) {
    try {
      return await startNamedTunnelOnce({ ...opts, hostname: host });
    } catch (err) {
      lastErr = err;
      if (!opts.args && /never connected/.test(err.message)) {
        try {
          return await startNamedTunnelOnce({ ...opts, hostname: host, protocol: 'http2' });
        } catch (err2) {
          lastErr = err2;
        }
      }
      if (!isRetryableTunnelError(lastErr) || i === attempts - 1) throw lastErr;
      const wait = backoffMs * 2 ** i;
      log?.(`${lastErr.message}. Retrying in ${Math.round(wait / 100) / 10}s (attempt ${i + 2}/${attempts})…`);
      await sleep(wait);
    }
  }
  throw lastErr;
}

function redact(text, secret) {
  if (!secret || !text) return text;
  return String(text).split(secret).join('[REDACTED]');
}

function startNamedTunnelOnce({
  hostname,
  tokenFile,
  configFile,
  command = 'cloudflared',
  args,
  protocol,
  timeoutMs = 30_000,
  env = process.env,
  spawnImpl = spawn,
}) {
  const bin = args && path.isAbsolute(command) ? command : findCloudflared(env, command);
  if (!bin) {
    return Promise.reject(
      new Error(
        '`cloudflared` not found on PATH. Run `rune serve setup --expose tunnel --hostname <host>` (downloads it to ~/.rune/bin), or install cloudflared yourself.',
      ),
    );
  }
  let secret = null;
  let argv = args;
  if (!argv) {
    if (tokenFile) {
      secret = readTunnelToken(tokenFile);
      argv = ['tunnel', '--no-autoupdate', ...(protocol ? ['--protocol', protocol] : []), 'run', '--token', secret];
    } else if (configFile) {
      argv = [
        'tunnel',
        '--no-autoupdate',
        ...(protocol ? ['--protocol', protocol] : []),
        '--config',
        configFile,
        'run',
      ];
    } else {
      return Promise.reject(new Error('Named tunnel requires --tunnel-token-file or --tunnel-config'));
    }
  }
  const publicUrl = `https://${hostname}`;
  return new Promise((resolve, reject) => {
    const child = spawnImpl(bin, argv, {
      stdio: ['ignore', 'pipe', 'pipe'],
      env,
      shell: false,
      windowsHide: true,
    });
    let buf = '';
    let done = false;
    const stop = () => {
      if (child.exitCode === null) child.kill('SIGTERM');
    };
    let lastErr = '';
    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      stop();
      reject(
        new Error(
          `cloudflared named tunnel for ${publicUrl} never connected to the Cloudflare edge within ${Math.round(timeoutMs / 1000)}s${lastErr ? ` (${redact(lastErr, secret)})` : ''} — outbound tunnel traffic may be blocked`,
        ),
      );
    }, timeoutMs);
    const onData = (c) => {
      if (done) return;
      const chunk = redact(c.toString('utf-8'), secret);
      buf = (buf + chunk).slice(-8192);
      const err = chunk.match(/ERR ([^\n]{0,160})/);
      if (err) lastErr = err[1].trim();
      if (/Registered tunnel connection/i.test(buf)) {
        done = true;
        clearTimeout(timer);
        resolve({ publicUrl, stop, child });
      }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.on('error', (err) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      reject(err);
    });
    child.on('exit', (code) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      reject(new Error(formatCloudflaredExit(code, redact(buf, secret), redact(lastErr, secret))));
    });
  });
}

function startTunnelOnce({ target, command = 'cloudflared', args, protocol, timeoutMs = 30_000, env = process.env }) {
  const bin = findCloudflared(env, command);
  if (!bin) {
    return Promise.reject(
      new Error(
        '`cloudflared` not found on PATH. Run `rune serve setup --expose tunnel` (downloads it to ~/.rune/bin), install it yourself (https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/), or drop --tunnel and use Caddy/nginx.',
      ),
    );
  }
  const argv = args || ['tunnel', '--no-autoupdate', ...(protocol ? ['--protocol', protocol] : []), '--url', target];
  return new Promise((resolve, reject) => {
    // windowsHide: a background `rune serve` has no console, so Windows would open a new one for cloudflared.
    const child = spawn(bin, argv, {
      stdio: ['ignore', 'pipe', 'pipe'],
      env,
      shell: false,
      windowsHide: true,
    });
    let buf = '';
    let done = false;
    const stop = () => {
      if (child.exitCode === null) child.kill('SIGTERM');
    };
    let url = null;
    let lastErr = '';
    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      stop();
      reject(
        new Error(
          url
            ? `cloudflared got ${url} but never connected to the Cloudflare edge within ${Math.round(timeoutMs / 1000)}s${lastErr ? ` (${lastErr})` : ''} — outbound tunnel traffic may be blocked`
            : `cloudflared did not report a tunnel URL within ${Math.round(timeoutMs / 1000)}s${lastErr ? ` (${lastErr})` : ''}`,
        ),
      );
    }, timeoutMs);
    const onData = (c) => {
      if (done) return;
      const chunk = c.toString('utf-8');
      buf = (buf + chunk).slice(-8192);
      url = url || parseTunnelUrl(buf);
      const err = chunk.match(/ERR ([^\n]{0,160})/);
      if (err) lastErr = err[1].trim();
      // The URL is allocated before the edge connection exists; wait for both.
      if (url && /Registered tunnel connection/i.test(buf)) {
        done = true;
        clearTimeout(timer);
        resolve({ publicUrl: url, stop, child });
      }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.on('error', (err) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      reject(err);
    });
    child.on('exit', (code) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      reject(new Error(formatCloudflaredExit(code, buf, lastErr)));
    });
  });
}
