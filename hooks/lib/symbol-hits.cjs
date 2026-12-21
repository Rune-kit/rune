'use strict';

// Orchestrator for symbol-hits: hits → enclosing symbols → one advisory block.
//
// Everything is bounded and fail-soft. A hook that throws, hangs or prints
// garbage is worse than no hook, so this module never throws and the entry
// point only ever writes one valid envelope (or nothing).

const path = require('node:path');
const fs = require('node:fs');
const { parseSearchHits } = require('./search-hits.cjs');
const { createOutlineCache, resolveEnclosing } = require('./symbol-outline.cjs');

const HEADER = '[symbols] definitions enclosing the search hits above (file:start-end symbol <- hit lines)';
const DEADLINE_MS = 1500;
const MAX_FILES = 20;
const MAX_LINES = 8;
const MAX_CHARS = 1200;
const MAX_HIT_LINES_PER_SYMBOL = 10;

function formatHitLines(hits) {
  const shown = hits.slice(0, MAX_HIT_LINES_PER_SYMBOL).join(',');
  const more = hits.length - MAX_HIT_LINES_PER_SYMBOL;
  return more > 0 ? `${shown},+${more}` : shown;
}

/**
 * Render resolved symbols as the model-facing block.
 *
 * @param {{file:string,start:number,end:number,name:string,hits:number[]}[]} entries
 * @returns {string | null}
 */
function formatBlock(entries, { maxLines = MAX_LINES, maxChars = MAX_CHARS } = {}) {
  if (!Array.isArray(entries) || entries.length === 0) return null;

  const lines = entries.map(
    (e) => `${e.file}:${e.start}-${e.end} ${e.name} <- ${formatHitLines(e.hits)}`,
  );
  const shown = lines.slice(0, maxLines);
  if (lines.length > shown.length) shown.push(`… +${lines.length - shown.length} more`);

  let text = [HEADER, ...shown].join('\n');
  if (text.length > maxChars) text = `${text.slice(0, Math.max(0, maxChars - 1))}…`;
  return text;
}

/** Project-relative forward-slash path, or null when outside the project. */
function relativeFile(projectRoot, file) {
  const rel = path.relative(projectRoot, file);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return null;
  return rel.split(path.sep).join('/');
}

/** Project root as the OS sees it, so it compares with realpath'd hit files. */
function realProjectRoot(root) {
  try {
    return fs.realpathSync.native ? fs.realpathSync.native(root) : fs.realpathSync(root);
  } catch {
    return root;
  }
}

/**
 * Annotate a PostToolUse event.
 *
 * @param {object} event
 * @param {{projectRoot?: string, now?: () => number}} [options]
 * @returns {string | null} additionalContext text, or null when nothing is worth saying
 */
function annotate(event, { projectRoot = process.cwd(), now = Date.now } = {}) {
  const root = realProjectRoot(projectRoot);
  const hits = parseSearchHits(event, { projectRoot: root });
  if (!hits) return null;

  const started = now();
  const cache = createOutlineCache({ projectRoot: root });
  const entries = new Map();
  const files = new Set();

  for (const hit of hits) {
    // Checked before each hit. It cannot interrupt one file's parse; the size
    // caps in the cache bound that work instead.
    if (now() - started > DEADLINE_MS) break;

    const seen = files.has(hit.file);
    if (!seen && files.size >= MAX_FILES) continue;

    const outline = cache.get(hit.file);
    if (!outline) continue;
    if (!seen) files.add(hit.file);

    const symbol = resolveEnclosing(outline, hit.line);
    if (!symbol) continue;

    const file = relativeFile(root, hit.file);
    if (!file) continue;

    // Identity is the range plus the qualified name: overloads of one name are
    // different symbols and must never be merged.
    const key = `${file}:${symbol.start}-${symbol.end}:${symbol.qualified}`;
    let entry = entries.get(key);
    if (!entry) {
      entry = { file, start: symbol.start, end: symbol.end, name: symbol.qualified, hits: [] };
      entries.set(key, entry);
    }
    entry.hits.push(hit.line);
  }

  return formatBlock([...entries.values()]);
}

module.exports = { annotate, formatBlock };
