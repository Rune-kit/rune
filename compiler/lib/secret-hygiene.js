/**
 * Secret hygiene for persisted state.
 *
 * Pattern ported from DeskDive's memory/telemetry secret rejectors
 * (MIT OR Apache-2.0), re-implemented for Rune. Findings never carry the full
 * secret: excerpts are redacted and only rule ids + line numbers are reported.
 *
 * Fail-open: callers treat a scan error as "nothing found"; this module never
 * throws for a missing, binary or unreadable file.
 */

import { closeSync, openSync, readSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';

const MAX_SCAN_BYTES = 2 * 1024 * 1024;

/**
 * Ordered rules. High-severity rules run first so overlapping matches keep the
 * more specific id.
 */
export const SECRET_RULES = Object.freeze([
  {
    id: 'pem-private-key',
    severity: 'high',
    re: /-----BEGIN (?:[A-Z0-9]+ )?PRIVATE KEY-----[\s\S]*?-----END (?:[A-Z0-9]+ )?PRIVATE KEY-----/g,
  },
  { id: 'aws-access-key', severity: 'high', re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g },
  {
    id: 'github-token',
    severity: 'high',
    re: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36}\b|\bgithub_pat_[A-Za-z0-9_]{22,}\b/g,
  },
  { id: 'slack-token', severity: 'high', re: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g },
  { id: 'sk-key', severity: 'high', re: /\bsk-[A-Za-z0-9_-]{20,}\b/g },
  { id: 'google-api-key', severity: 'high', re: /\bAIza[0-9A-Za-z_-]{35}\b/g },
  { id: 'bearer-token', severity: 'high', re: /\bBearer\s+[A-Za-z0-9._~+/-]{20,}=*/g },
  {
    id: 'secret-assignment',
    severity: 'medium',
    // Lookbehind instead of \b so `access_token=`, `client_secret=` match too.
    // Values that are paths, env placeholders or already-redacted are not secrets.
    re: /(?<![A-Za-z0-9])(?:password|passwd|api[_-]?key|secret|token)\b\s*[:=]\s*["']?(?!\/|\$\{|\[REDACTED:)([^\s"',;]{8,})/gi,
  },
  {
    id: 'high-entropy',
    severity: 'medium',
    // Linear match, then filter: 32+ chars, mixed upper/lower/digit, not a hex hash.
    re: /[A-Za-z0-9_-]{32,}/g,
    accept: (match) =>
      /[A-Z]/.test(match) && /[a-z]/.test(match) && /[0-9]/.test(match) && !/^[0-9a-f]+$/i.test(match),
  },
]);

const SEVERITY_RANK = { high: 0, medium: 1 };

/** Redacted, single-line excerpt: first 4 + last 2 characters. */
function excerptOf(match) {
  const flat = match.replace(/\s+/g, ' ').trim();
  if (flat.length <= 8) return `${flat.slice(0, 2)}…`;
  return `${flat.slice(0, 4)}…${flat.slice(-2)}`.slice(0, 64);
}

function lineAt(newlines, index) {
  let lo = 0;
  let hi = newlines.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (newlines[mid] < index) lo = mid + 1;
    else hi = mid;
  }
  return lo + 1;
}

/**
 * Scan text for secrets.
 * @returns {Array<{ id: string, severity: 'high'|'medium', line: number, excerpt: string }>}
 */
export function scanText(text, { rules = SECRET_RULES } = {}) {
  if (typeof text !== 'string' || text.length === 0) return [];
  const newlines = [];
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) newlines.push(i);
  const candidates = [];
  for (const rule of rules) {
    for (const match of text.matchAll(rule.re)) {
      if (!match[0]) continue;
      if (rule.accept && !rule.accept(match[0])) continue;
      candidates.push({
        id: rule.id,
        severity: rule.severity,
        index: match.index ?? 0,
        length: match[0].length,
        line: lineAt(newlines, match.index ?? 0),
        excerpt: excerptOf(match[0]),
      });
    }
  }
  candidates.sort(
    (a, b) =>
      (SEVERITY_RANK[a.severity] ?? 9) - (SEVERITY_RANK[b.severity] ?? 9) ||
      a.index - b.index ||
      b.length - a.length,
  );
  const kept = [];
  for (const c of candidates) {
    const overlaps = kept.some((k) => c.index < k.index + k.length && k.index < c.index + c.length);
    if (!overlaps) kept.push(c);
  }
  return kept
    .sort((a, b) => a.index - b.index)
    .map(({ id, severity, line, excerpt }) => ({ id, severity, line, excerpt }));
}

/** Replace every detected secret with `[REDACTED:<rule>]`. */
export function redactText(text, { rules = SECRET_RULES } = {}) {
  let out = String(text ?? '');
  for (const rule of rules) {
    out = out.replace(rule.re, (match) =>
      rule.accept && !rule.accept(match) ? match : `[REDACTED:${rule.id}]`,
    );
  }
  return out;
}

/** True when filePath resolves inside <cwd>/.rune. */
export function isRuneStatePath(filePath, cwd = process.cwd()) {
  if (!filePath) return false;
  const root = path.resolve(cwd, '.rune');
  const rel = path.relative(root, path.resolve(cwd, String(filePath)));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/**
 * Scan one persisted state file. Only `.rune/` paths are read; anything else,
 * a missing file, or a binary file is reported as skipped.
 * @returns {{ path: string, skipped: boolean, findings: Array }}
 */
export function scanRuneStateFile(filePath, cwd = process.cwd()) {
  const resolved = path.resolve(cwd, String(filePath));
  const result = { path: resolved, skipped: true, truncated: false, findings: [] };
  if (!isRuneStatePath(resolved, cwd)) return result;
  let fd;
  try {
    // Follow symlinks, then re-check containment on the real paths.
    const rootReal = realpathSync(path.resolve(cwd, '.rune'));
    const fileReal = realpathSync(resolved);
    const rel = path.relative(rootReal, fileReal);
    if (rel.startsWith('..') || path.isAbsolute(rel)) return result;
    const stat = statSync(fileReal);
    if (!stat.isFile()) return result;
    const size = Math.min(stat.size, MAX_SCAN_BYTES);
    const buf = Buffer.alloc(size);
    fd = openSync(fileReal, 'r');
    let read = 0;
    while (read < size) {
      const n = readSync(fd, buf, read, size - read, read);
      if (n <= 0) break;
      read += n;
    }
    const bytes = buf.subarray(0, read);
    if (bytes.subarray(0, 1024).includes(0)) return result; // binary
    result.skipped = false;
    result.truncated = stat.size > MAX_SCAN_BYTES;
    result.findings = scanText(bytes.toString('utf8'));
  } catch {
    /* missing or unreadable → skipped */
  } finally {
    if (fd !== undefined) {
      try {
        closeSync(fd);
      } catch {
        /* ignore */
      }
    }
  }
  return result;
}
