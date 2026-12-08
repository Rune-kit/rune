/**
 * Critical zones — read `.rune/critical.json` (written by `rune onboard`,
 * skills/onboard/scripts/detect-invariants.js) and tell which changed files
 * fall inside a zone. completion-gate uses this to remind the agent that
 * property tests and runtime invariants are required there.
 *
 * File shape: { version: 1, requires: {...}, zones: [{ tag, globs: [...], files?: [...], why?, source }] }
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { matchGlob } from './test-integrity.js';

export const CRITICAL_REL = path.join('.rune', 'critical.json');

/** @returns {{zones: object[], requires: object} | null} */
export function loadCritical(root) {
  try {
    const data = JSON.parse(readFileSync(path.join(root, CRITICAL_REL), 'utf-8'));
    if (!data || !Array.isArray(data.zones)) return null;
    const zones = data.zones.filter((z) => z && typeof z.tag === 'string' && Array.isArray(z.globs));
    return { zones, requires: data.requires || { propertyTests: true, runtimeInvariants: true } };
  } catch {
    return null;
  }
}

/**
 * Which zones do these repo-relative paths touch?
 * @returns {Array<{tag: string, files: string[], why?: string}>}
 */
export function touchedZones(critical, relPaths) {
  if (!critical) return [];
  const out = [];
  for (const zone of critical.zones) {
    const files = relPaths.filter(
      (rel) => zone.globs.some((g) => matchGlob(rel, g)) || (zone.files || []).includes(rel),
    );
    if (files.length) out.push({ tag: zone.tag, files, why: zone.why });
  }
  return out;
}

/** Repo-relative paths from `git status --porcelain` lines (renames → new path). */
export function pathsFromPorcelain(lines) {
  return lines
    .map((l) => l.slice(3).trim())
    .map((p) => (p.includes(' -> ') ? p.split(' -> ').pop() : p))
    .map((p) => p.replace(/^"|"$/g, ''));
}

/** One advisory block for completion-gate, or '' when nothing critical was touched. */
export function criticalReminder(touched, requires = {}) {
  if (!touched.length) return '';
  const needs = [
    requires.propertyTests !== false ? 'a property-based test (skills/test/references/property-based.md)' : '',
    requires.runtimeInvariants !== false ? 'runtime invariant assertions at the boundary' : '',
  ].filter(Boolean);
  const lines = touched.map((z) => `  • ${z.tag}: ${z.files.slice(0, 5).join(', ')}${z.files.length > 5 ? ', …' : ''}`);
  return `[Rune critical zones] This change touches critical code — it needs ${needs.join(' and ')}:\n${lines.join('\n')}`;
}
