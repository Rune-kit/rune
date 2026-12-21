/**
 * Loop guard — no-progress / repeat detection for long agent runs.
 *
 * Pattern ported from DeskDive's repeat guard (MIT OR Apache-2.0), re-implemented
 * for Rune: fingerprint the (tool, arguments) pair, persist the consecutive count
 * per session, warn at `warnAt`, block at `blockAt`. Only hashes are stored.
 *
 * Fail-open by design: a missing/corrupt/unwritable state file never blocks a
 * tool call. The caller (hook-dispatch) decides whether a verdict blocks.
 */

import { createHash } from 'node:crypto';
import {
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';

const DEFAULT_MAX_AGE_MS = 86_400_000;
const DEFAULT_MAX_ENTRIES = 64;

/** Deterministic JSON: object keys sorted recursively, array order kept. */
export function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(',')}}`;
}

/** SHA-256 of the tool name plus its normalized arguments. */
export function fingerprint(tool, input) {
  const payload = `${String(tool ?? '')}\n${stableStringify(input ?? {})}`;
  return createHash('sha256').update(payload).digest('hex');
}

/** Session ids become file names: lowercase, `sess-` prefix, cap the length. */
function safeSession(sessionID) {
  const base = String(sessionID ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  // The `sess-` prefix also keeps Windows reserved stems (con, nul, com1…) safe.
  return `sess-${base || 'anonymous'}`;
}

function statePath(stateDir, sessionID) {
  return path.join(stateDir, `${safeSession(sessionID)}.json`);
}

function readState(file) {
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'));
    if (parsed && typeof parsed === 'object' && parsed.entries && typeof parsed.entries === 'object') {
      return parsed;
    }
  } catch {
    /* missing or corrupt → start fresh */
  }
  return { updatedAt: 0, entries: {} };
}

function writeState(file, state) {
  mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(state)}\n`);
  renameSync(tmp, file);
}

/**
 * Count one tool call and return the verdict.
 * @returns {{ level: 'ok'|'warn'|'block', count: number, fingerprint: string }}
 */
export function evaluateLoop({
  sessionID,
  tool,
  input,
  stateDir = path.join(process.cwd(), '.rune', 'cache', 'loop-guard'),
  warnAt = 3,
  blockAt = 5,
  now = Date.now(),
} = {}) {
  const fp = fingerprint(tool, input);
  const file = statePath(stateDir, sessionID);
  const state = readState(file);
  const previous = state.entries[fp];
  // Two hook processes on one session can race read-modify-write and lose an
  // increment; that fails safe (under-count), so no lock is taken.
  const count = previous && Number.isFinite(previous.count) ? previous.count + 1 : 1;
  // Consecutive semantics: only the current call is kept, so a different call resets.
  const next = { updatedAt: now, entries: { [fp]: { count, last: now } } };
  try {
    writeState(file, next);
  } catch {
    /* fail open: an unwritable state dir must never block a tool call */
  }
  const level = count >= blockAt ? 'block' : count >= warnAt ? 'warn' : 'ok';
  return { level, count, fingerprint: fp };
}

/** Reset a session's streak (e.g. after an exempt read-only tool). */
export function resetLoopState(
  sessionID,
  stateDir = path.join(process.cwd(), '.rune', 'cache', 'loop-guard'),
  now = Date.now(),
) {
  try {
    const file = statePath(stateDir, sessionID);
    // Hot path: a read-only call between writes must not rewrite an empty state.
    if (Object.keys(readState(file).entries).length === 0) return true;
    writeState(file, { updatedAt: now, entries: {} });
    return true;
  } catch {
    return false;
  }
}

/** Drop stale entries/files. Returns the number of entries removed. */
export function pruneLoopState(
  stateDir,
  { now = Date.now(), maxAgeMs = DEFAULT_MAX_AGE_MS, maxEntries = DEFAULT_MAX_ENTRIES } = {},
) {
  let files;
  try {
    files = readdirSync(stateDir).filter((f) => f.endsWith('.json'));
  } catch {
    return 0;
  }
  let removed = 0;
  for (const name of files) {
    const file = path.join(stateDir, name);
    let state;
    try {
      state = JSON.parse(readFileSync(file, 'utf8'));
    } catch {
      continue;
    }
    if (!state || typeof state !== 'object' || !state.entries || typeof state.entries !== 'object') continue;
    const kept = Object.entries(state.entries)
      .filter(([, entry]) => entry && Number.isFinite(entry.last) && now - entry.last <= maxAgeMs)
      .sort((a, b) => b[1].last - a[1].last)
      .slice(0, maxEntries);
    const dropped = Object.keys(state.entries).length - kept.length;
    removed += dropped;
    if (kept.length === 0) {
      try {
        unlinkSync(file);
      } catch {
        /* ignore */
      }
      continue;
    }
    // Rewrite only when something was dropped: pruning runs on the hot path and
    // must not clobber a concurrent increment (read-modify-write).
    if (dropped === 0) continue;
    state.entries = Object.fromEntries(kept);
    try {
      writeState(file, state);
    } catch {
      /* ignore */
    }
  }
  return removed;
}
