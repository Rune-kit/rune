/**
 * proc.mjs — spawn helpers that behave the same on Linux, macOS and Windows.
 *
 * On Windows `npm` is `npm.cmd`: spawning bare `npm` fails with ENOENT, and Node >= 20 refuses to
 * spawn a .cmd/.bat file without a shell (EINVAL). `git` and `gh` are real .exe files and must NOT
 * go through cmd.exe, because cmd re-splits arguments that contain spaces (PR titles, notes, ...).
 */
import { execFileSync, spawnSync } from 'node:child_process';

export const isWin = process.platform === 'win32';
export const npmBin = isWin ? 'npm.cmd' : 'npm';

/** Only .cmd / .bat shims need a shell on Windows. */
export function needsShell(cmd, platform = process.platform) {
  return platform === 'win32' && /\.(cmd|bat)$/i.test(cmd);
}

export function spawnSyncX(cmd, args, opts = {}) {
  return spawnSync(cmd, args, { shell: needsShell(cmd), ...opts });
}

export function execFileSyncX(cmd, args, opts = {}) {
  return execFileSync(cmd, args, { shell: needsShell(cmd), ...opts });
}

/** Line endings differ by checkout (core.autocrlf on Windows); content comparison must not care. */
export function normalizeEol(text) {
  return String(text).replace(/\r\n?/g, '\n');
}
