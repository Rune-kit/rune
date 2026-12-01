/**
 * Detect the installed OpenCode major (1 or 2).
 *
 * The compiler must stay deterministic, so this is only called by commands that
 * already know they are targeting OpenCode (`init`, `build`, `hooks install`).
 * `RUNE_OPENCODE_VERSION` wins over the binary, which keeps CI and tests
 * reproducible when OpenCode is not installed.
 */

import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * @param {{ env?: Record<string,string|undefined>, run?: typeof spawnSync, homedir?: string, platform?: NodeJS.Platform }} [options]
 * @returns {{ major: 1|2, raw: string, source: 'env'|'cli' } | null}
 */
export function detectOpenCodeVersion({
  env = process.env,
  run = spawnSync,
  homedir = os.homedir(),
  platform = process.platform,
} = {}) {
  const override = env.RUNE_OPENCODE_VERSION;
  if (override) {
    const parsed = parseMajor(override);
    return parsed ? { major: parsed, raw: String(override), source: 'env' } : null;
  }

  for (const binary of candidates(homedir, platform)) {
    const result = run(binary, ['--version'], { encoding: 'utf-8', timeout: 5000, windowsHide: true });
    if (result?.error || result?.status !== 0) continue;
    const raw = String(result.stdout ?? '').trim();
    const major = parseMajor(raw);
    if (major) return { major, raw, source: 'cli' };
  }
  return null;
}

/** OpenCode's curl installer puts the binary in `~/.opencode/bin`. */
function candidates(homedir, platform) {
  const local = path.join(homedir, '.opencode', 'bin', platform === 'win32' ? 'opencode.exe' : 'opencode');
  return Array.from(new Set([existsSync(local) ? local : null, 'opencode'].filter(Boolean)));
}

/** Parse `2.4.3`, `opencode v2.4.3`, or an explicit `1`/`2`. */
export function parseMajor(text) {
  const match = String(text ?? '').match(/(\d+)(?:\.\d+)?/);
  if (!match) return null;
  const major = Number(match[1]);
  if (major === 1 || major === 2) return major;
  return major > 2 ? 2 : null;
}

/**
 * Resolve the effective version for a build: explicit flag → env → detection.
 * Defaults to 2 (the current native format) when nothing answers.
 *
 * @param {{ flag?: string|boolean, env?: Record<string,string|undefined>, run?: typeof spawnSync, homedir?: string, platform?: NodeJS.Platform }} [options]
 * @returns {1|2}
 */
export function resolveOpenCodeVersion({ flag, env = process.env, run = spawnSync, homedir, platform } = {}) {
  if (typeof flag === 'string' && flag !== '') {
    const parsed = parseMajor(flag);
    if (parsed) return parsed;
  }
  const detected = detectOpenCodeVersion({ env, run, homedir, platform });
  return detected?.major ?? 2;
}
