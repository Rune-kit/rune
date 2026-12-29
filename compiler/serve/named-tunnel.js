/**
 * Cloudflare named tunnel provisioning for `rune serve setup --expose tunnel --hostname <host>`.
 *
 * Two modes:
 *   1. Remote-managed via Cloudflare API (`CLOUDFLARE_API_TOKEN`): creates the
 *      tunnel, sets ingress `hostname -> http://127.0.0.1:<port>`, creates a
 *      proxied CNAME `<hostname> -> <tunnel-id>.cfargotunnel.com`, and stores
 *      the tunnel token in a 0600 file (never in serve.json, never printed).
 *   2. Locally managed fallback via `cloudflared` CLI: `tunnel login`,
 *      `tunnel create`, `tunnel route dns`, and a 0600 local YAML config file.
 */

import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { defaultConfigPath } from './auth.js';

const CF_API = 'https://api.cloudflare.com/client/v4';
const HOSTNAME_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;
const UUID_RE = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i;

/** Strip scheme/path and validate a DNS hostname (must have at least one dot). */
export function normalizeHostname(raw) {
  if (typeof raw !== 'string') throw new Error('Invalid --hostname: expected a domain name');
  const cleaned = raw
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/.*$/, '')
    .replace(/\.$/, '')
    .toLowerCase();
  if (!cleaned || cleaned.length > 253 || !HOSTNAME_RE.test(cleaned)) {
    throw new Error(`Invalid --hostname "${raw}": expected a hostname like rune.example.com`);
  }
  return cleaned;
}

/** Default 0600 file for a Cloudflare named-tunnel token (next to serve.json). */
export function defaultTunnelTokenPath(configPath = defaultConfigPath()) {
  const dir = path.dirname(configPath);
  const stem = path.basename(configPath, path.extname(configPath)) || 'serve';
  return path.join(dir, `${stem}-tunnel.token`);
}

/** Default 0600 YAML file for a locally managed cloudflared tunnel config. */
export function defaultTunnelConfigPath(configPath = defaultConfigPath()) {
  const dir = path.dirname(configPath);
  const stem = path.basename(configPath, path.extname(configPath)) || 'serve';
  return path.join(dir, `${stem}-tunnel.yml`);
}

/** Write sensitive content to a 0600 file (creating parent dir 0700). */
export function writeSecretFile(file, content) {
  const abs = path.resolve(file);
  mkdirSync(path.dirname(abs), { recursive: true, mode: 0o700 });
  writeFileSync(abs, content, { mode: 0o600 });
  try {
    chmodSync(abs, 0o600);
  } catch {
    /* non-POSIX fs (Windows) — best effort */
  }
  return abs;
}

/** Read and trim a stored tunnel token. Never throws the token content. */
export function readTunnelToken(tokenFile) {
  if (!tokenFile || !existsSync(tokenFile)) {
    throw new Error(`Cloudflare tunnel token file not found: ${tokenFile || '(unset)'}`);
  }
  const token = readFileSync(tokenFile, 'utf-8').trim();
  if (!token) throw new Error(`Cloudflare tunnel token file is empty: ${tokenFile}`);
  return token;
}

/** Deterministic tunnel name derived from hostname (safe for Cloudflare API). */
export function defaultTunnelName(hostname) {
  const slug = String(hostname)
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return `rune-${slug || 'serve'}`;
}

/** Candidate parent zone names for a hostname, most specific first. */
export function candidateZones(hostname) {
  const labels = normalizeHostname(hostname).split('.');
  const out = [];
  for (let i = 1; i <= labels.length - 1; i++) {
    const z = labels.slice(i).join('.');
    if (z.includes('.')) out.push(z);
  }
  // Also allow apex hostname itself if someone passes a 2-label zone name.
  if (labels.length === 2) out.unshift(labels.join('.'));
  return out;
}

async function cfRequest(fetchImpl, apiToken, method, endpoint, body) {
  const res = await fetchImpl(`${CF_API}${endpoint}`, {
    method,
    headers: {
      Authorization: `Bearer ${apiToken}`,
      'Content-Type': 'application/json',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data;
  try {
    data = await res.json();
  } catch {
    throw new Error(`Cloudflare API ${method} ${endpoint} returned HTTP ${res.status} (non-JSON)`);
  }
  if (!res.ok || data?.success === false) {
    const msg =
      (Array.isArray(data?.errors) &&
        data.errors
          .map((e) => e.message || e.code)
          .filter(Boolean)
          .join('; ')) ||
      `HTTP ${res.status}`;
    throw new Error(`Cloudflare API ${method} ${endpoint} failed: ${msg}`);
  }
  return data.result;
}

/**
 * Provision a remote-managed Cloudflare named tunnel via the Cloudflare API.
 * Saves the tunnel token to `tokenFile` (0600) and never returns or logs it.
 */
export async function provisionCloudflareNamedTunnel({
  apiToken,
  hostname,
  port = 8787,
  accountId = null,
  zoneId = null,
  tunnelName = null,
  tokenFile,
  fetchImpl = fetch,
  log = () => {},
}) {
  if (!apiToken) throw new Error('CLOUDFLARE_API_TOKEN is required for API-managed tunnel provisioning');
  const host = normalizeHostname(hostname);
  const name = tunnelName || defaultTunnelName(host);
  if (!tokenFile) throw new Error('tokenFile path is required');

  // 1. Resolve zone & account if not provided
  let resolvedZoneId = zoneId;
  let resolvedAccountId = accountId;
  if (!resolvedZoneId || !resolvedAccountId) {
    for (const candidate of candidateZones(host)) {
      const zones = await cfRequest(
        fetchImpl,
        apiToken,
        'GET',
        `/zones?name=${encodeURIComponent(candidate)}&status=active`,
      );
      if (Array.isArray(zones) && zones.length > 0) {
        resolvedZoneId = resolvedZoneId || zones[0].id;
        resolvedAccountId = resolvedAccountId || zones[0].account?.id;
        break;
      }
    }
  }
  if (!resolvedZoneId || !resolvedAccountId) {
    throw new Error(
      `Could not find an active Cloudflare zone for ${host}. Pass --cf-account and --cf-zone (or set CLOUDFLARE_ACCOUNT_ID / CLOUDFLARE_ZONE_ID).`,
    );
  }

  // 2. Check existing DNS record before creating anything so we never clobber user DNS
  const existingDns = await cfRequest(
    fetchImpl,
    apiToken,
    'GET',
    `/zones/${resolvedZoneId}/dns_records?name=${encodeURIComponent(host)}`,
  );
  if (Array.isArray(existingDns) && existingDns.length > 0) {
    throw new Error(
      `DNS record for ${host} already exists (${existingDns[0].type} → ${existingDns[0].content}). Remove it first or pick another --hostname.`,
    );
  }

  // 3. Create remote-managed tunnel
  log(`Creating Cloudflare named tunnel "${name}" for ${host}…`);
  const created = await cfRequest(fetchImpl, apiToken, 'POST', `/accounts/${resolvedAccountId}/cfd_tunnel`, {
    name,
    config_src: 'cloudflare',
  });
  const tunnelId = created?.id;
  if (!tunnelId) throw new Error('Cloudflare API did not return a tunnel id');

  let token = created?.token;
  if (!token) {
    token = await cfRequest(fetchImpl, apiToken, 'GET', `/accounts/${resolvedAccountId}/cfd_tunnel/${tunnelId}/token`);
  }
  if (typeof token !== 'string' || !token.trim()) {
    throw new Error(`Cloudflare API did not return a run token for tunnel ${tunnelId}`);
  }

  // 4. Configure ingress: hostname -> http://127.0.0.1:<port>
  await cfRequest(fetchImpl, apiToken, 'PUT', `/accounts/${resolvedAccountId}/cfd_tunnel/${tunnelId}/configurations`, {
    config: {
      ingress: [{ hostname: host, service: `http://127.0.0.1:${port}` }, { service: 'http_status:404' }],
    },
  });

  // 5. Create proxied CNAME <hostname> -> <tunnelId>.cfargotunnel.com
  const target = `${tunnelId}.cfargotunnel.com`;
  const dnsRecord = await cfRequest(fetchImpl, apiToken, 'POST', `/zones/${resolvedZoneId}/dns_records`, {
    type: 'CNAME',
    name: host,
    content: target,
    proxied: true,
    ttl: 1,
  });

  // 6. Store token in a 0600 file, never returned or logged
  const savedTokenFile = writeSecretFile(tokenFile, `${token.trim()}\n`);
  log(`Saved Cloudflare tunnel token to ${savedTokenFile} (0600).`);

  return {
    mode: 'token',
    tunnelId,
    tunnelName: name,
    hostname: host,
    tokenFile: savedTokenFile,
    accountId: resolvedAccountId,
    zoneId: resolvedZoneId,
    dnsRecordId: dnsRecord?.id || null,
    cnameTarget: target,
  };
}

/** Render a locally managed cloudflared YAML config. */
export function buildLocalTunnelConfigYaml({ tunnelId, credentialsFile, hostname, port = 8787 }) {
  const host = normalizeHostname(hostname);
  const esc = (s) => JSON.stringify(String(s));
  return [
    `tunnel: ${tunnelId}`,
    `credentials-file: ${esc(credentialsFile)}`,
    'ingress:',
    `  - hostname: ${host}`,
    `    service: http://127.0.0.1:${port}`,
    '  - service: http_status:404',
    '',
  ].join('\n');
}

/**
 * Fallback: provision a locally managed named tunnel via the `cloudflared` CLI
 * (`tunnel login` → `tunnel create` → `tunnel route dns` → local YAML config).
 */
export function provisionLocalNamedTunnel({
  cloudflaredBin,
  hostname,
  port = 8787,
  tunnelName = null,
  configFile,
  homeDir = os.homedir(),
  run = spawnSync,
  log = () => {},
}) {
  if (!cloudflaredBin) throw new Error('cloudflared binary path is required');
  const host = normalizeHostname(hostname);
  const name = tunnelName || defaultTunnelName(host);
  if (!configFile) throw new Error('configFile path is required');

  const cfDir = path.join(homeDir, '.cloudflared');
  const certPath = path.join(cfDir, 'cert.pem');
  if (!existsSync(certPath)) {
    log('No ~/.cloudflared/cert.pem found — launching `cloudflared tunnel login` (complete in your browser)…');
    const login = run(cloudflaredBin, ['tunnel', 'login'], {
      encoding: 'utf-8',
      timeout: 300_000,
      windowsHide: true,
    });
    if (login.status !== 0) {
      throw new Error(
        `cloudflared tunnel login failed: ${String(login.stderr || login.stdout || '').trim() || `exit ${login.status}`}`,
      );
    }
  }

  log(`Creating local Cloudflare named tunnel "${name}"…`);
  const created = run(cloudflaredBin, ['tunnel', 'create', name], {
    encoding: 'utf-8',
    timeout: 60_000,
    windowsHide: true,
  });
  const createOut = `${created.stdout || ''}\n${created.stderr || ''}`;
  if (created.status !== 0) {
    throw new Error(`cloudflared tunnel create failed: ${createOut.trim() || `exit ${created.status}`}`);
  }
  const match = createOut.match(UUID_RE);
  if (!match) throw new Error(`Could not parse tunnel ID from cloudflared output: ${createOut.trim()}`);
  const tunnelId = match[1];
  const credentialsFile = path.join(cfDir, `${tunnelId}.json`);

  log(`Routing DNS ${host} → tunnel ${tunnelId}…`);
  const routed = run(cloudflaredBin, ['tunnel', 'route', 'dns', tunnelId, host], {
    encoding: 'utf-8',
    timeout: 60_000,
    windowsHide: true,
  });
  if (routed.status !== 0) {
    throw new Error(
      `cloudflared tunnel route dns failed: ${String(routed.stderr || routed.stdout || '').trim() || `exit ${routed.status}`}`,
    );
  }

  const yaml = buildLocalTunnelConfigYaml({ tunnelId, credentialsFile, hostname: host, port });
  const savedConfigFile = writeSecretFile(configFile, yaml);
  log(`Saved local cloudflared config to ${savedConfigFile} (0600).`);

  return {
    mode: 'config',
    tunnelId,
    tunnelName: name,
    hostname: host,
    configFile: savedConfigFile,
    credentialsFile,
    cnameTarget: `${tunnelId}.cfargotunnel.com`,
  };
}
