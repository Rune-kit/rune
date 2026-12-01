/**
 * Config resolution — one value per key, with provenance.
 *
 * `rune.config.json` is the documented surface, but a value can also come from
 * a `RUNE_*` environment variable (CI) or a CLI flag (one-off). Before this
 * module each command read the file directly, so "why is it using codex?" had no
 * answer. `resolveConfig` collapses every source into one object and remembers
 * where each leaf came from, which is what `rune config explain` prints.
 *
 * Precedence (lowest first): defaults → rune.config.json → RUNE_* env → CLI.
 */

import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

export const CONFIG_VERSION = 1;
export const CONFIG_FILE = 'rune.config.json';

/** Every leaf path the compiler understands. Extend only with a migration. */
export const CONFIG_KEYS = Object.freeze([
  'platform',
  'source',
  'skills.disabled',
  'extensions.enabled',
  'output.index',
  'output.manifest',
  'tiers.pro',
  'tiers.business',
]);

/** Non-leaf keys accepted at the top level (`$schema` is editor metadata). */
const KNOWN_ROOTS = new Set(['$schema', 'version', 'platform', 'source', 'skills', 'extensions', 'output', 'tiers']);

/**
 * Environment overrides. Deliberately a short allowlist: env vars are a CI
 * affordance, not a second config file.
 */
export const ENV_BINDINGS = Object.freeze({
  platform: 'RUNE_PLATFORM',
  'skills.disabled': 'RUNE_DISABLE_SKILLS',
  'extensions.enabled': 'RUNE_EXTENSIONS',
  'output.index': 'RUNE_OUTPUT_INDEX',
});

export const DEFAULT_CONFIG = Object.freeze({
  version: CONFIG_VERSION,
  platform: null,
  source: '@rune-kit/rune',
  skills: Object.freeze({ disabled: Object.freeze([]) }),
  extensions: Object.freeze({ enabled: null }),
  output: Object.freeze({ index: true, manifest: true }),
  tiers: Object.freeze({}),
});

// ─── Dotted-path helpers ───

/** @param {object} obj @param {string} dotted */
export function getPath(obj, dotted) {
  if (!dotted) return obj;
  let cur = obj;
  for (const part of dotted.split('.')) {
    if (cur == null || typeof cur !== 'object') return undefined;
    cur = cur[part];
  }
  return cur;
}

function setPath(obj, dotted, value) {
  const parts = dotted.split('.');
  let cur = obj;
  for (const part of parts.slice(0, -1)) {
    if (cur[part] == null || typeof cur[part] !== 'object') cur[part] = {};
    cur = cur[part];
  }
  cur[parts.at(-1)] = value;
}

/** Leaf paths of an object: `{a:{b:1}}` → `['a.b']`. Arrays are leaves. */
export function leafPaths(obj, prefix = '') {
  if (obj == null || typeof obj !== 'object' || Array.isArray(obj)) return prefix ? [prefix] : [];
  const out = [];
  for (const [key, value] of Object.entries(obj)) {
    out.push(...leafPaths(value, prefix ? `${prefix}.${key}` : key));
  }
  return out;
}

// ─── Coercion ───

function toList(value) {
  if (Array.isArray(value)) {
    return value.map((v) => String(v).trim()).filter(Boolean);
  }
  if (typeof value === 'string') {
    const raw = value.trim();
    if (!raw || raw === 'none' || raw === '-') return [];
    return raw
      .split(',')
      .map((v) => v.trim())
      .filter(Boolean);
  }
  return [];
}

/** `null` means "every discovered pack"; `[]` means "no packs". */
function toPackList(value) {
  if (value == null) return null;
  if (Array.isArray(value)) return value.length === 0 ? [] : value.map((v) => String(v).trim()).filter(Boolean);
  const raw = String(value).trim();
  if (!raw || raw === 'all' || raw === '*') return null;
  if (raw === 'none' || raw === '-') return [];
  return raw
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);
}

function toBool(value, fallback) {
  if (value == null) return fallback;
  if (typeof value === 'boolean') return value;
  const raw = String(value).trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(raw)) return true;
  if (['0', 'false', 'no', 'off'].includes(raw)) return false;
  return fallback;
}

const COERCE = {
  'skills.disabled': toList,
  'extensions.enabled': toPackList,
  'output.index': (v, fallback) => toBool(v, fallback),
  'output.manifest': (v, fallback) => toBool(v, fallback),
  platform: (v) => (v == null ? null : String(v).trim() || null),
  source: (v, fallback) => (v == null || String(v).trim() === '' ? fallback : String(v).trim()),
  'tiers.pro': (v) => (v == null || String(v).trim() === '' ? undefined : String(v).trim()),
  'tiers.business': (v) => (v == null || String(v).trim() === '' ? undefined : String(v).trim()),
};

// ─── Suggestions ───

/** Levenshtein distance, capped early by length difference. */
export function editDistance(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

/** Closest known key within a small edit distance, or null. */
export function suggestKey(unknown, candidates = CONFIG_KEYS) {
  let best = null;
  let bestScore = Infinity;
  for (const candidate of candidates) {
    const score = editDistance(unknown.toLowerCase(), candidate.toLowerCase());
    if (score < bestScore) {
      best = candidate;
      bestScore = score;
    }
  }
  const threshold = Math.max(2, Math.floor(unknown.length / 3));
  return best && bestScore <= threshold ? best : null;
}

/**
 * Unknown keys in the raw file. Silently ignores non-objects (version, $schema).
 *
 * @param {object} raw
 * @returns {Array<{ key: string, suggestion: string|null }>}
 */
export function findUnknownKeys(raw) {
  if (raw == null || typeof raw !== 'object' || Array.isArray(raw)) return [];
  const unknown = [];

  for (const rootKey of Object.keys(raw)) {
    if (!KNOWN_ROOTS.has(rootKey)) {
      unknown.push({ key: rootKey, suggestion: suggestKey(rootKey) });
      continue;
    }
    const value = raw[rootKey];
    if (value == null || typeof value !== 'object' || Array.isArray(value)) continue;
    if (rootKey === 'tiers' || rootKey === 'skills' || rootKey === 'extensions' || rootKey === 'output') {
      for (const childKey of Object.keys(value)) {
        const dotted = `${rootKey}.${childKey}`;
        if (!CONFIG_KEYS.includes(dotted)) {
          unknown.push({ key: dotted, suggestion: suggestKey(dotted) });
        }
      }
    }
  }
  return unknown;
}

// ─── Resolution ───

/**
 * Load + resolve the project config.
 *
 * @param {object} options
 * @param {string} options.projectRoot
 * @param {object} [options.args] - parsed CLI flags ({ platform, disable, extensions })
 * @param {Record<string,string|undefined>} [options.env]
 * @param {object} [options.raw] - bypass the file (tests)
 * @returns {Promise<{
 *   config: object,
 *   sources: Record<string, string>,
 *   warnings: string[],
 *   exists: boolean,
 *   filePath: string,
 *   raw: object
 * }>}
 */
export async function resolveConfig({ projectRoot, args = {}, env = process.env, raw } = {}) {
  const filePath = path.join(projectRoot, CONFIG_FILE);
  const warnings = [];
  let fileConfig = raw;
  let exists = false;

  if (fileConfig === undefined) {
    if (existsSync(filePath)) {
      exists = true;
      try {
        fileConfig = JSON.parse(await readFile(filePath, 'utf8'));
      } catch (err) {
        warnings.push(`${CONFIG_FILE} is not valid JSON — ignoring it (${err.message})`);
        fileConfig = {};
      }
    } else {
      fileConfig = {};
    }
  } else {
    exists = true;
  }

  if (fileConfig == null || typeof fileConfig !== 'object' || Array.isArray(fileConfig)) {
    warnings.push(`${CONFIG_FILE} must be a JSON object — ignoring it`);
    fileConfig = {};
  }

  for (const { key, suggestion } of findUnknownKeys(fileConfig)) {
    warnings.push(`unknown config key "${key}"${suggestion ? ` — did you mean "${suggestion}"?` : ''} (ignored)`);
  }

  const cliValues = {
    platform: args.platform,
    'skills.disabled': args.disable,
    'extensions.enabled': args.extensions,
  };

  const config = { version: CONFIG_VERSION };
  const sources = {};

  if ('$schema' in fileConfig) config.$schema = fileConfig.$schema;

  for (const key of CONFIG_KEYS) {
    const fallback = getPath(DEFAULT_CONFIG, key);
    let value = fallback;
    let source = 'default';

    const fromFile = getPath(fileConfig, key);
    if (fromFile !== undefined) {
      value = fromFile;
      source = CONFIG_FILE;
    }

    const envVar = ENV_BINDINGS[key];
    if (envVar && env[envVar] !== undefined && env[envVar] !== '') {
      value = env[envVar];
      source = `env:${envVar}`;
    }

    if (cliValues[key] !== undefined && cliValues[key] !== false) {
      value = cliValues[key];
      source = 'cli';
    }

    const coerce = COERCE[key] ?? ((v) => v);
    const coerced = coerce(value, fallback);

    if (coerced === undefined) {
      sources[key] = 'default';
      continue;
    }
    if (key.startsWith('tiers.') && (coerced === undefined || coerced === null)) {
      sources[key] = 'default';
      continue;
    }
    setPath(config, key, coerced);
    sources[key] = source;
  }

  // Keep declared-but-missing tier entries out of the resolved object.
  if (config.tiers && Object.keys(config.tiers).length === 0) delete config.tiers;

  return { config, sources, warnings, exists, filePath, raw: fileConfig };
}

/** Mask helper for `rune config explain`: arrays and nulls print readably. */
export function formatValue(value) {
  if (value == null) return '(none)';
  if (Array.isArray(value)) return value.length === 0 ? '(empty)' : value.join(', ');
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

/**
 * Render the provenance table.
 *
 * @param {Awaited<ReturnType<typeof resolveConfig>>} loaded
 * @param {string} [key] - a single dotted key
 */
export function formatConfigExplain(loaded, key) {
  const lines = [];
  const status = loaded.exists ? loaded.filePath : `${loaded.filePath} (not found — defaults only)`;

  if (key) {
    const value = getPath(loaded.config, key);
    if (value === undefined) {
      lines.push(`  ✗ Unknown config key: ${key}`);
      const suggestion = suggestKey(key);
      if (suggestion) lines.push(`    Did you mean "${suggestion}"?`);
      return lines.join('\n');
    }
    lines.push(`  ${key} = ${formatValue(value)}  (${loaded.sources[key] ?? 'default'})`);
    return lines.join('\n');
  }

  lines.push(`  Config: ${status}`);
  if (loaded.warnings.length > 0) {
    for (const warning of loaded.warnings) lines.push(`  ⚠ ${warning}`);
  }
  lines.push('');

  const width = Math.max(...CONFIG_KEYS.map((k) => k.length));
  for (const dotted of CONFIG_KEYS) {
    const value = formatValue(getPath(loaded.config, dotted));
    const source = loaded.sources[dotted] ?? 'default';
    lines.push(`  ${dotted.padEnd(width)}  ${value.padEnd(24)} ${source}`);
  }

  lines.push('');
  lines.push('  Precedence: defaults → rune.config.json → env → CLI flags');
  lines.push(
    `  Env overrides: ${Object.values(ENV_BINDINGS)
      .map((v) => v)
      .join(', ')}`,
  );
  return lines.join('\n');
}

// ─── Migration ───

/**
 * Registered format migrations, applied in order by `migrateConfig`.
 *
 * Each entry maps one version to the next:
 *   { from: 1, to: 2, apply(config) { delete config.oldKey; return ['removed oldKey']; } }
 *
 * Adding a migration means: bump `version` in `rune init`, update
 * docs/config-schema.json, and add a test in compiler/__tests__/config.test.js.
 */
export const MIGRATIONS = [];

/**
 * Bring a raw config object up to `CONFIG_VERSION`.
 *
 * @param {object} raw
 * @param {{ target?: number }} [options]
 * @returns {{ ok: boolean, config: object|null, changes: string[], fromVersion?: number, toVersion?: number, error?: string }}
 */
export function migrateConfig(raw, { target = CONFIG_VERSION } = {}) {
  const changes = [];

  if (raw == null || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, config: null, changes, error: 'config must be a JSON object' };
  }

  const config = structuredClone(raw);

  if (config.version == null) {
    config.version = CONFIG_VERSION;
    changes.push(`added missing "version": ${CONFIG_VERSION}`);
    return { ok: true, config, changes, fromVersion: null, toVersion: CONFIG_VERSION };
  }

  const version = Number(config.version);
  if (!Number.isInteger(version) || version < 1) {
    return { ok: false, config: null, changes, error: `invalid config version: ${config.version}` };
  }
  if (version > target) {
    return {
      ok: true,
      config,
      changes,
      fromVersion: version,
      toVersion: version,
      error: `config version ${version} is newer than this Rune (${target}) — update Rune instead`,
    };
  }

  let current = version;
  while (current < target) {
    const step = MIGRATIONS.find((m) => m.from === current);
    if (!step) {
      return {
        ok: false,
        config: null,
        changes,
        fromVersion: version,
        error: `no migration path from config version ${current} to ${target}`,
      };
    }
    changes.push(...(step.apply(config) ?? []));
    current = step.to;
    config.version = current;
  }

  return { ok: true, config, changes, fromVersion: version, toVersion: current };
}
