/**
 * Non-destructive MCP registration for host agent configs.
 *
 * Pattern ported from DeskDive's `connect` command (MIT OR Apache-2.0),
 * re-implemented for Rune: edit only Rune's own MCP entry, keep every other
 * key/server, write atomically, and never persist a literal key (env
 * placeholders only).
 */

import {
  chmodSync,
  closeSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** Hosts whose config is JSON and safe to edit in place. */
export const WRITABLE_HOSTS = Object.freeze(['opencode', 'cursor']);

function assertWritable(host) {
  if (!WRITABLE_HOSTS.includes(host)) {
    throw new Error(`"${host}" has no writable config file. Writable hosts: ${WRITABLE_HOSTS.join(', ')}`);
  }
}

/**
 * Where a host keeps its MCP config.
 * @param {'opencode'|'cursor'} host
 * @param {{ projectRoot?: string, home?: string, global?: boolean }} [opts]
 */
export function hostConfigPath(host, { projectRoot = process.cwd(), home = os.homedir(), global = false } = {}) {
  assertWritable(host);
  if (host === 'opencode') {
    return global
      ? path.join(home, '.config', 'opencode', 'opencode.json')
      : path.join(projectRoot, '.opencode', 'opencode.json');
  }
  return global ? path.join(home, '.cursor', 'mcp.json') : path.join(projectRoot, '.cursor', 'mcp.json');
}

/** The Rune MCP entry for a host. Env placeholders only — never a key. */
export function runeEntry(host, url) {
  assertWritable(host);
  if (host === 'opencode') {
    return {
      type: 'remote',
      url,
      oauth: false,
      headers: { Authorization: 'Bearer {env:RUNE_KEY}' },
    };
  }
  // biome-ignore lint/suspicious/noTemplateCurlyInString: Cursor expands ${env:…} itself
  return { url, headers: { Authorization: 'Bearer ${env:RUNE_KEY}' } };
}

function serversOf(config, host) {
  assertWritable(host);
  if (host === 'opencode') {
    if (!config.mcp || typeof config.mcp !== 'object') config.mcp = {};
    if (!config.mcp.servers || typeof config.mcp.servers !== 'object') config.mcp.servers = {};
    return config.mcp.servers;
  }
  if (!config.mcpServers || typeof config.mcpServers !== 'object') config.mcpServers = {};
  return config.mcpServers;
}

function cloneConfig(config) {
  if (config === undefined || config === null) return {};
  if (typeof config !== 'object' || Array.isArray(config)) {
    throw new Error('config must be a JSON object');
  }
  return structuredClone(config);
}

/**
 * Merge the Rune entry into a host config.
 * @returns {{ config: object, changed: boolean }}
 */
export function mergeMcpEntry(config, host, entry) {
  const next = cloneConfig(config);
  const servers = serversOf(next, host);
  const changed = JSON.stringify(servers.rune) !== JSON.stringify(entry);
  servers.rune = entry;
  return { config: next, changed };
}

/** Remove only the Rune entry. @returns {{ config: object, changed: boolean }} */
export function removeMcpEntry(config, host) {
  const next = cloneConfig(config);
  assertWritable(host);
  const servers = host === 'opencode' ? next.mcp?.servers : next.mcpServers;
  const changed = Boolean(servers && Object.hasOwn(servers, 'rune'));
  if (changed) delete servers.rune;
  return { config: next, changed };
}

/** Write JSON through a temp file in the same directory, fsync, then rename. */
export function writeConfigAtomic(filePath, config) {
  mkdirSync(path.dirname(filePath), { recursive: true });
  // Write through a symlinked config (dotfiles) instead of replacing the link.
  let target = filePath;
  let mode = 0o644;
  try {
    if (lstatSync(filePath).isSymbolicLink()) target = realpathSync(filePath);
    mode = statSync(target).mode & 0o7777;
  } catch {
    /* new file */
  }
  const tmp = `${target}.${process.pid}.${Date.now()}.tmp`;
  let fd;
  try {
    fd = openSync(tmp, 'w', mode);
    writeSync(fd, `${JSON.stringify(config, null, 2)}\n`);
    fsyncSync(fd);
    closeSync(fd);
    fd = undefined;
    chmodSync(tmp, mode);
    renameSync(tmp, target);
  } catch (err) {
    if (fd !== undefined) {
      try {
        closeSync(fd);
      } catch {
        /* ignore */
      }
    }
    try {
      rmSync(tmp, { force: true });
    } catch {
      /* ignore */
    }
    throw err;
  }
}
