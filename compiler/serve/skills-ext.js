/**
 * MCP Skills extension (SEP-2640, `io.modelcontextprotocol/skills`) adapter
 * backed by Rune's skill catalog.
 *
 * Maps each Rune entry to `skill://<tier>/<id>/SKILL.md` and exposes its
 * references under `skill://<tier>/<id>/<relPath>`, with sha256 digests,
 * byte sizes, and directory listing (`directoryRead`). Every file read
 * goes through `catalog.readMain` / `catalog.readReference` so Rune's
 * existing path confinement and `maxBytes` limits remain enforced.
 */

import { createHash } from 'node:crypto';
import path from 'node:path';
import { DIRECTORY_MIME_TYPE, SkillsExtension } from '@modelcontextprotocol/server/ext/skills';

const PAGE_SIZE = 100;
const DEFAULT_TTL_MS = 300_000;

const MIME_BY_EXT = {
  '.md': 'text/markdown',
  '.json': 'application/json',
  '.yaml': 'application/yaml',
  '.yml': 'application/yaml',
  '.csv': 'text/csv',
  '.html': 'text/html',
  '.css': 'text/css',
  '.xml': 'application/xml',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.cjs': 'text/javascript',
  '.ts': 'text/typescript',
};

function mimeFor(relPath) {
  return MIME_BY_EXT[path.extname(relPath).toLowerCase()] || 'text/plain';
}

function sha256(text) {
  return `sha256:${createHash('sha256').update(text, 'utf8').digest('hex')}`;
}

function skillBaseUri(entry) {
  return `skill://${entry.tier}/${entry.id}`;
}

function buildMetadata(entry) {
  const meta = {
    tier: String(entry.tier),
    kind: String(entry.kind),
  };
  if (entry.layer) meta.layer = String(entry.layer);
  if (entry.group) meta.group = String(entry.group);
  return meta;
}

/**
 * Parse a `skill://<tier>/<id>/<relPath>` (or directory `skill://<tier>/<id>/...`) URI.
 * Returns null if the URI is malformed or attempts path traversal.
 */
export function parseSkillUri(uri) {
  if (typeof uri !== 'string' || !uri.startsWith('skill://')) return null;
  const rest = uri.slice('skill://'.length);
  const parts = rest.split('/');
  if (parts.length < 2) return null;
  const [tier, id, ...pathParts] = parts;
  if (!tier || !id) return null;
  if (pathParts.some((seg) => seg === '..' || seg.includes('\\') || seg.includes('\0'))) return null;
  const relPath = pathParts.join('/');
  return { tier, id, relPath };
}

function buildSkillRecord(catalog, entry) {
  const base = skillBaseUri(entry);
  const main = catalog.readMain(entry);
  const mainBytes = Buffer.byteLength(main.text, 'utf8');
  const resources = [
    {
      uri: `${base}/SKILL.md`,
      digest: sha256(main.text),
      size: mainBytes,
    },
  ];
  const refs = catalog.references(entry);
  for (const rel of refs) {
    try {
      const refData = catalog.readReference(entry, rel);
      resources.push({
        uri: `${base}/${rel}`,
        digest: sha256(refData.text),
        size: Buffer.byteLength(refData.text, 'utf8'),
      });
    } catch {
      // Skip unreadable or oversized references without breaking the skill entry.
    }
  }
  const desc = String(entry.description || entry.name || entry.id)
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 1024);
  return {
    uri: `${base}/SKILL.md`,
    frontmatter: {
      name: entry.id,
      description: desc || entry.id,
      metadata: buildMetadata(entry),
    },
    resources,
  };
}

/**
 * Create a `SkillsExtension` (`io.modelcontextprotocol/skills`) backed by a Rune catalog.
 */
export function createRuneSkillsExtension(catalog, { pageSize = PAGE_SIZE, ttlMs = DEFAULT_TTL_MS } = {}) {
  /** Cache of built Skill records keyed by `${tier}/${id}` for the current catalog snapshot. */
  let cachedSize = -1;
  let cache = new Map();

  function ensureCache() {
    if (cachedSize !== catalog.size) {
      cache = new Map();
      cachedSize = catalog.size;
    }
  }

  function findEntry(tier, id) {
    const entry = catalog.find(id);
    if (!entry || entry.tier !== tier) return null;
    return entry;
  }

  function getRecord(entry) {
    ensureCache();
    const key = `${entry.tier}/${entry.id}`;
    let rec = cache.get(key);
    if (!rec) {
      rec = buildSkillRecord(catalog, entry);
      cache.set(key, rec);
    }
    return rec;
  }

  const source = {
    async list({ cursor } = {}) {
      const all = catalog.all();
      const offset = cursor ? Number.parseInt(cursor, 10) : 0;
      const start = Number.isInteger(offset) && offset >= 0 ? offset : 0;
      const slice = all.slice(start, start + pageSize);
      const skills = slice.map((entry) => getRecord(entry));
      const nextOffset = start + slice.length;
      return nextOffset < all.length ? { skills, nextCursor: String(nextOffset) } : { skills };
    },

    async get(uri) {
      const parsed = parseSkillUri(uri);
      if (!parsed || parsed.relPath !== 'SKILL.md') return undefined;
      const entry = findEntry(parsed.tier, parsed.id);
      if (!entry) return undefined;
      return getRecord(entry);
    },

    async read(uri) {
      const parsed = parseSkillUri(uri);
      if (!parsed || !parsed.relPath) return undefined;
      const entry = findEntry(parsed.tier, parsed.id);
      if (!entry) return undefined;
      try {
        if (parsed.relPath === 'SKILL.md') {
          const { text } = catalog.readMain(entry);
          return { text, mimeType: 'text/markdown' };
        }
        const { text } = catalog.readReference(entry, parsed.relPath);
        return { text, mimeType: mimeFor(parsed.relPath) };
      } catch {
        return undefined;
      }
    },

    async readDirectory(uri, { cursor } = {}) {
      const parsed = parseSkillUri(uri);
      if (!parsed) return undefined;
      const entry = findEntry(parsed.tier, parsed.id);
      if (!entry) return undefined;
      const prefix = parsed.relPath.replace(/\/+$/, '');
      const base = skillBaseUri(entry);
      const allPaths = ['SKILL.md', ...catalog.references(entry)];
      const directDirs = new Set();
      const directFiles = [];
      for (const rel of allPaths) {
        let remainder;
        if (!prefix) {
          remainder = rel;
        } else if (rel.startsWith(`${prefix}/`)) {
          remainder = rel.slice(prefix.length + 1);
        } else {
          continue;
        }
        const slash = remainder.indexOf('/');
        if (slash === -1) {
          directFiles.push({
            uri: `${base}/${rel}`,
            name: remainder,
            mimeType: mimeFor(rel),
          });
        } else {
          directDirs.add(remainder.slice(0, slash));
        }
      }
      if (prefix && directDirs.size === 0 && directFiles.length === 0) return undefined;
      const dirResources = [...directDirs].sort().map((name) => ({
        uri: `${base}/${prefix ? `${prefix}/` : ''}${name}/`,
        name: `${name}/`,
        mimeType: DIRECTORY_MIME_TYPE,
      }));
      directFiles.sort((a, b) => a.name.localeCompare(b.name));
      const allResources = [...dirResources, ...directFiles];
      const offset = cursor ? Number.parseInt(cursor, 10) : 0;
      const start = Number.isInteger(offset) && offset >= 0 ? offset : 0;
      const slice = allResources.slice(start, start + pageSize);
      const nextOffset = start + slice.length;
      return nextOffset < allResources.length
        ? { resources: slice, nextCursor: String(nextOffset) }
        : { resources: slice };
    },
  };

  return new SkillsExtension({
    source,
    baseUri: 'skill://',
    cacheHint: { ttlMs, cacheScope: 'private' },
    onWarning: () => {},
  });
}
