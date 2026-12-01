/**
 * Build manifest — reproducible output snapshots.
 *
 * `rune build --manifest` writes a `rune-manifest.json` that records everything
 * the compiler consumed (Rune version, runtime, config snapshot, tier versions)
 * plus a SHA-256 for every emitted file. Two builds of the same source on the
 * same Rune version must produce the same hashes; when they do not, something in
 * the transform pipeline changed by accident.
 *
 * The manifest is deliberately:
 *   - timestamp-free, so it is byte-stable and diffable in git
 *   - path-free (no absolute paths), so it never leaks a machine layout
 *   - content-only for files that Rune merges into (AGENTS.md), where only the
 *     managed `<!-- rune:<adapter>:start -->` block is hashed
 */

import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

export const MANIFEST_VERSION = 1;
export const MANIFEST_FILE = 'rune-manifest.json';

/** OS/editor droppings that must never enter a hash. */
const IGNORED_FILES = new Set(['.DS_Store', 'Thumbs.db', 'desktop.ini']);

/** First managed block wins: `<!-- rune:codex:start --> … <!-- rune:codex:end -->`. */
const MANAGED_BLOCK = /<!--\s*rune:([a-z0-9-]+):start\s*-->([\s\S]*?)<!--\s*rune:\1:end\s*-->/;

/** Severity ranking — higher wins when summarising a diff. */
export const SEVERITY = Object.freeze({ LOW: 1, MEDIUM: 2, HIGH: 3, CRITICAL: 4 });

const SEVERITY_LABEL = Object.freeze({
  [SEVERITY.LOW]: 'low',
  [SEVERITY.MEDIUM]: 'medium',
  [SEVERITY.HIGH]: 'high',
  [SEVERITY.CRITICAL]: 'critical',
});

/** Severities that fail the command unless `--strict` relaxes nothing. */
const BLOCKING = new Set([SEVERITY.CRITICAL, SEVERITY.HIGH, SEVERITY.MEDIUM]);

// ─── Hashing ───

/** @param {string} text @returns {string} `sha256:<hex>` */
export function hashText(text) {
  return `sha256:${createHash('sha256').update(text, 'utf8').digest('hex')}`;
}

/** @param {Buffer} buffer @returns {string} `sha256:<hex>` */
export function hashBuffer(buffer) {
  return `sha256:${createHash('sha256').update(buffer).digest('hex')}`;
}

/**
 * Extract the Rune-managed block from a shared file (AGENTS.md and friends).
 * Returns null when the file has no managed markers.
 *
 * @param {string} text
 * @returns {{ adapter: string, content: string } | null}
 */
export function extractManagedBlock(text) {
  const match = text.match(MANAGED_BLOCK);
  if (!match) return null;
  return { adapter: match[1], content: match[2].trim() };
}

// ─── Collection ───

/** Recursively list files, sorted for deterministic traversal. */
export async function walkFiles(root) {
  const files = [];
  async function visit(dir) {
    const entries = await readdir(dir, { withFileTypes: true });
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const entry of entries) {
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) await visit(abs);
      else if (entry.isFile() && !IGNORED_FILES.has(entry.name)) files.push(abs);
    }
  }
  await visit(root);
  return files;
}

/** Path relative to `root`, always with forward slashes. */
export function relativeKey(root, absPath) {
  return path.relative(root, absPath).split(path.sep).join('/');
}

/**
 * Hash everything a build emitted.
 *
 * Files under `outputDir` are hashed in place. `externalFiles` (adapter index
 * files, merged AGENTS.md, openclaw manifest …) live elsewhere under the output
 * root; when one carries managed markers only the managed block is hashed, with
 * a `#rune-block` suffix in the key — so user content around the block does not
 * register as compiler drift.
 *
 * @param {{ outputRoot: string, outputDir: string|null, externalFiles?: string[], pathBase?: string }} options
 * @returns {Promise<Record<string, string>>} pathBase-relative path → hash
 */
export async function snapshotOutput({ outputRoot, outputDir, externalFiles = [], pathBase = outputRoot }) {
  /** @type {Record<string, string>} */
  const files = {};

  if (outputDir) {
    const outputDirAbs = path.resolve(outputRoot, outputDir);
    if (existsSync(outputDirAbs)) {
      for (const abs of await walkFiles(outputDirAbs)) {
        files[relativeKey(pathBase, abs)] = hashBuffer(await readFile(abs));
      }
    }
  }

  for (const external of externalFiles) {
    const abs = path.resolve(outputRoot, external);
    if (!existsSync(abs)) continue;
    const buffer = await readFile(abs);
    const key = relativeKey(pathBase, abs);
    const block = extractManagedBlock(buffer.toString('utf8'));
    if (block) {
      files[`${key}#rune-block`] = hashText(block.content);
    } else {
      files[key] = hashBuffer(buffer);
    }
  }

  return sortKeys(files);
}

/** Deterministic key order for JSON output. */
export function sortKeys(obj) {
  /** @type {Record<string, unknown>} */
  const sorted = {};
  for (const key of Object.keys(obj).sort()) sorted[key] = obj[key];
  return sorted;
}

// ─── Manifest ───

/**
 * The subset of config that can change compiler output. Paths and machine
 * specifics are excluded on purpose (the `exclude=True` rule).
 *
 * @param {object} config
 */
export function snapshotConfig(config = {}) {
  return {
    platform: config.platform ?? null,
    source: config.source ?? '@rune-kit/rune',
    skills: { disabled: [...(config.skills?.disabled ?? [])] },
    extensions: { enabled: config.extensions?.enabled ?? null },
    output: { index: config.output?.index !== false },
  };
}

/**
 * Build a manifest for a finished build.
 *
 * @param {object} options
 * @param {string} options.runeRoot
 * @param {string} options.outputRoot
 * @param {object} options.adapter
 * @param {object} options.stats - buildAll() result
 * @param {object} options.config - resolved config
 * @param {object} [options.tiers] - detected tiers ({ pro, business } with .version)
 * @param {string[]} [options.externalFiles] - absolute paths written outside outputDir
 * @param {string} [options.pathBase] - base for manifest keys (defaults to outputRoot)
 * @returns {Promise<object>}
 */
export async function createManifest({
  runeRoot,
  outputRoot,
  adapter,
  stats,
  config,
  tiers = {},
  externalFiles = [],
  pathBase = outputRoot,
  platformVersion = null,
}) {
  const pkg = await readJson(path.join(runeRoot, 'package.json'), {});
  const files = await snapshotOutput({ outputRoot, outputDir: adapter.outputDir, externalFiles, pathBase });
  const externalKeys = externalFiles
    .filter((abs) => existsSync(abs))
    .map((abs) => relativeKey(pathBase, abs))
    .filter((rel) => !adapter.outputDir || !rel.startsWith(`${adapter.outputDir.replaceAll('\\', '/')}/`))
    .sort();

  return {
    manifestVersion: MANIFEST_VERSION,
    rune: { version: typeof pkg.version === 'string' ? pkg.version : 'unknown' },
    runtime: {
      node: process.version,
      platform: process.platform,
      arch: process.arch,
    },
    build: {
      platform: adapter.name,
      platformVersion: platformVersion == null ? null : Number(platformVersion),
      outputDir: adapter.outputDir,
      source: config.source ?? '@rune-kit/rune',
      config: snapshotConfig(config),
      tiers: {
        pro: tiers?.pro?.version ?? null,
        business: tiers?.business?.version ?? null,
      },
      counts: {
        skills: stats.skillCount ?? 0,
        packs: stats.packCount ?? 0,
        templates: stats.templateCount ?? 0,
        injections: stats.injectionsApplied ?? 0,
      },
      externalFiles: externalKeys,
    },
    files,
  };
}

async function readJson(filePath, fallback) {
  try {
    return JSON.parse(await readFile(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

/** Serialise deterministically: sorted file keys, 2-space indent, trailing newline. */
export function serializeManifest(manifest) {
  const ordered = {
    ...manifest,
    files: sortKeys(manifest.files ?? {}),
  };
  return `${JSON.stringify(ordered, null, 2)}\n`;
}

/** @param {string} filePath @param {object} manifest */
export async function writeManifest(filePath, manifest) {
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, serializeManifest(manifest), 'utf8');
}

/**
 * Read and validate a manifest.
 *
 * @param {string} filePath
 * @returns {Promise<object>}
 * @throws when the file is missing, not JSON, or a newer manifest version
 */
export async function readManifest(filePath) {
  let raw;
  try {
    raw = await readFile(filePath, 'utf8');
  } catch {
    throw new Error(`manifest not found: ${filePath}`);
  }

  let manifest;
  try {
    manifest = JSON.parse(raw);
  } catch {
    throw new Error(`manifest is not valid JSON: ${filePath}`);
  }

  if (manifest?.manifestVersion == null) {
    throw new Error(`not a Rune build manifest: ${filePath}`);
  }
  if (manifest.manifestVersion > MANIFEST_VERSION) {
    throw new Error(
      `manifest version ${manifest.manifestVersion} is newer than this Rune (${MANIFEST_VERSION}) — update Rune`,
    );
  }
  if (!manifest.files || typeof manifest.files !== 'object') {
    throw new Error(`manifest is missing its file hashes: ${filePath}`);
  }
  return manifest;
}

// ─── Comparison ───

function diff(entries, kind, severity, detail) {
  entries.push({ kind, severity, ...detail });
}

/**
 * Compare a freshly built manifest against an expected one.
 *
 * @param {object} actual - what this machine just produced
 * @param {object} expected - the manifest being verified against
 * @returns {{ healthy: boolean, blocking: boolean, severity: number, diffs: object[] }}
 */
export function compareManifests(actual, expected) {
  /** @type {object[]} */
  const diffs = [];

  if (actual?.rune?.version !== expected?.rune?.version) {
    diff(diffs, 'rune-version', SEVERITY.CRITICAL, {
      expected: expected?.rune?.version ?? null,
      actual: actual?.rune?.version ?? null,
    });
  }

  if (actual?.build?.platform !== expected?.build?.platform) {
    diff(diffs, 'platform', SEVERITY.CRITICAL, {
      expected: expected?.build?.platform ?? null,
      actual: actual?.build?.platform ?? null,
    });
  }

  if ((actual?.build?.platformVersion ?? null) !== (expected?.build?.platformVersion ?? null)) {
    diff(diffs, 'platform-version', SEVERITY.HIGH, {
      expected: expected?.build?.platformVersion ?? null,
      actual: actual?.build?.platformVersion ?? null,
    });
  }

  const tiersExpected = expected?.build?.tiers ?? {};
  const tiersActual = actual?.build?.tiers ?? {};
  for (const tier of ['pro', 'business']) {
    if ((tiersExpected[tier] ?? null) !== (tiersActual[tier] ?? null)) {
      diff(diffs, 'tier-version', SEVERITY.HIGH, {
        tier,
        expected: tiersExpected[tier] ?? null,
        actual: tiersActual[tier] ?? null,
      });
    }
  }

  const configExpected = JSON.stringify(expected?.build?.config ?? null);
  const configActual = JSON.stringify(actual?.build?.config ?? null);
  if (configExpected !== configActual) {
    diff(diffs, 'config', SEVERITY.HIGH, {
      expected: expected?.build?.config ?? null,
      actual: actual?.build?.config ?? null,
    });
  }

  if ((actual?.runtime?.platform ?? null) !== (expected?.runtime?.platform ?? null)) {
    diff(diffs, 'runtime-platform', SEVERITY.LOW, {
      expected: expected?.runtime?.platform ?? null,
      actual: actual?.runtime?.platform ?? null,
    });
  }
  if ((actual?.runtime?.node ?? null) !== (expected?.runtime?.node ?? null)) {
    diff(diffs, 'runtime-node', SEVERITY.LOW, {
      expected: expected?.runtime?.node ?? null,
      actual: actual?.runtime?.node ?? null,
    });
  }

  const filesExpected = expected?.files ?? {};
  const filesActual = actual?.files ?? {};

  for (const [file, hash] of Object.entries(filesExpected)) {
    if (!(file in filesActual)) {
      diff(diffs, 'missing', SEVERITY.MEDIUM, { file, expected: hash });
    } else if (filesActual[file] !== hash) {
      diff(diffs, 'changed', SEVERITY.HIGH, { file, expected: hash, actual: filesActual[file] });
    }
  }
  for (const file of Object.keys(filesActual)) {
    if (!(file in filesExpected)) diff(diffs, 'extra', SEVERITY.LOW, { file });
  }

  const severity = diffs.reduce((max, d) => Math.max(max, d.severity), 0);
  return {
    healthy: diffs.length === 0,
    blocking: diffs.some((d) => BLOCKING.has(d.severity)),
    severity,
    diffs: diffs.sort(
      (a, b) => b.severity - a.severity || String(a.file ?? a.kind).localeCompare(String(b.file ?? b.kind)),
    ),
  };
}

const KIND_LABEL = Object.freeze({
  'rune-version': 'Rune version differs',
  platform: 'platform differs',
  'tier-version': 'tier version differs',
  config: 'config differs',
  'runtime-platform': 'OS platform differs',
  'runtime-node': 'Node version differs',
  changed: 'output changed',
  missing: 'output missing',
  extra: 'unexpected file',
});

/** Human-readable report for `doctor --against` and `build --reproduce`. */
export function formatManifestDiff(result, { manifestPath = MANIFEST_FILE, checked = null } = {}) {
  const lines = [];
  const counts = result.diffs.reduce((acc, d) => {
    acc[d.kind] = (acc[d.kind] ?? 0) + 1;
    return acc;
  }, {});

  if (result.healthy) {
    lines.push(`  ✓ Manifest match — ${checked ?? 'every'} file(s) identical to ${manifestPath}`);
    return lines.join('\n');
  }

  const parts = Object.entries(counts)
    .map(([kind, n]) => `${n} ${KIND_LABEL[kind] ?? kind}`)
    .join(', ');
  lines.push(`  ! Manifest drift vs ${manifestPath} — ${parts}`);
  lines.push('');

  const MAX = 12;
  for (const d of result.diffs.slice(0, MAX)) {
    const label = SEVERITY_LABEL[d.severity];
    const detail =
      d.kind === 'rune-version'
        ? `expected ${d.expected}, got ${d.actual}`
        : d.kind === 'tier-version'
          ? `${d.tier}: expected ${d.expected ?? '(none)'}, got ${d.actual ?? '(none)'}`
          : d.kind === 'changed'
            ? `${d.file} — ${String(d.expected).slice(0, 19)}… → ${String(d.actual).slice(0, 19)}…`
            : d.kind === 'missing'
              ? `${d.file} — in manifest, not on disk`
              : d.kind === 'extra'
                ? `${d.file} — on disk, not in manifest`
                : d.kind === 'config'
                  ? 'config snapshot differs (skills/output/tiers)'
                  : `${d.kind}: expected ${d.expected}, got ${d.actual}`;
    lines.push(`  [${label}] ${detail}`);
  }
  if (result.diffs.length > MAX) {
    lines.push(`  …and ${result.diffs.length - MAX} more`);
  }
  return lines.join('\n');
}

export { SEVERITY_LABEL };
