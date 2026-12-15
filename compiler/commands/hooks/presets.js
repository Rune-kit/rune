/**
 * Hook preset definitions for `rune hooks install`.
 *
 * Presets:
 *   - strict  — dispatcher blocks on BLOCK verdict (returns non-zero exit)
 *   - gentle  — dispatcher warns only (always exits 0), adds --gentle flag
 *   - off     — no hooks installed (uninstall semantics)
 *
 * Each hook command is `rune hook-dispatch <skill>` so the dispatcher owns
 * skill→command mapping. Commands carry the RUNE_MANAGED signature so we can
 * detect and cleanly replace them without comment markers (settings.json is JSON).
 */

import { readFileSync } from 'node:fs';

export const RUNE_MANAGED_SIGNATURE = 'rune hook-dispatch';

/**
 * The completion-gate Stop hook runs the project's typecheck/lint/test
 * (compiler/lib/verify-checks.js), so it needs far more than the 30–60s a
 * runtime gives a hook by default. 600s covers the checks' own 540s budget.
 */
export const STOP_GATE_TIMEOUT_SECONDS = 600;

/** Shared relative path to avoid per-file duplication. */
export const SETTINGS_REL_PATH = '.claude/settings.json';

/** Version of this package — hook commands pin to it (see DISPATCH_CMD). */
export const PACKAGE_VERSION = (() => {
  try {
    return JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url), 'utf-8')).version;
  } catch {
    return 'latest';
  }
})();

/**
 * Pinned to the installed version. An unpinned `npx @rune-kit/rune` would run
 * whatever is newest on the registry at every tool call — slow (registry
 * lookup) and a supply-chain risk. With an exact version npx reuses its cache;
 * `rune doctor --hooks` reports drift after an upgrade, and re-running
 * `rune hooks install` re-pins.
 */
export const DISPATCH_CMD = `npx --yes @rune-kit/rune@${PACKAGE_VERSION} hook-dispatch`;

/**
 * Regex that matches the dispatch invocation Rune writes or a local fast path.
 * Matches:
 *   `npx [--yes] @rune-kit/rune[@<version>] hook-dispatch`
 *   `rune hook-dispatch` / `rune.cmd` / `rune.exe` (optional path prefix)
 * A later `rune hooks install` must replace that entry, not append `npx` beside it.
 * Does NOT match strings that merely contain those words (`my-rune`, `hook-dispatch-runner`, echo).
 */
const RUNE_DISPATCH_RE =
  /(?:^|\s)(?:npx(?:\s+--yes)?\s+@rune-kit\/rune(?:@[\w.-]+)?|(?:[^\s"']*[/\\])?rune(?:\.cmd|\.exe)?)\s+hook-dispatch(?![\w-])/;

/**
 * Regex that matches tier-emitted commands. Install keeps `${RUNE_*_ROOT}` on
 * hosts that expand it. Grok's PowerShell runner does not, so the Grok adapter
 * writes `node "<absolute>/hooks/run-hook.cjs"` instead. Both shapes are
 * Rune-managed so the next install replaces them.
 */
const RUNE_TIER_RE = /\$\{RUNE_[A-Z][A-Z0-9_]*_ROOT\}|(?:^|\s)node\s+["'][^"']*[/\\]hooks[/\\]run-hook\.cjs["']/;

/**
 * Build a preset hooks block for merging into `.claude/settings.json`.
 *
 * @param {'strict'|'gentle'} preset
 * @returns {Object} — { hooks: { PreToolUse: [...], PostToolUse: [...], Stop: [...] } }
 */
export function buildPreset(preset) {
  if (preset !== 'strict' && preset !== 'gentle') {
    throw new Error(`Unknown preset: ${preset}. Use 'strict' or 'gentle'.`);
  }

  const flag = preset === 'gentle' ? ' --gentle' : '';

  // strict: also gate Read so the privacy mesh stops a private key from being
  // read into context, not just edited. Kept as its own matcher group so tier
  // entries that join `Edit|Write` (e.g. Pro context-sense) never run on Read.
  const readGuard =
    preset === 'strict'
      ? [
          {
            matcher: 'Read',
            hooks: [{ type: 'command', command: `${DISPATCH_CMD} preflight`, async: false }],
          },
        ]
      : [];

  return {
    hooks: {
      PreToolUse: [
        {
          matcher: 'Edit|Write',
          hooks: [
            {
              type: 'command',
              command: `${DISPATCH_CMD} preflight${flag}`,
              async: preset === 'gentle',
            },
          ],
        },
        {
          matcher: 'Bash',
          hooks: [
            {
              type: 'command',
              command: `${DISPATCH_CMD} sentinel${flag}`,
              async: false,
            },
          ],
        },
        ...readGuard,
      ],
      PostToolUse: [
        {
          matcher: 'Edit|Write',
          hooks: [
            {
              type: 'command',
              command: `${DISPATCH_CMD} dependency-doctor${flag}`,
              async: true,
            },
          ],
        },
        {
          matcher: 'mcp__.*|WebFetch|Read',
          hooks: [
            {
              type: 'command',
              command: `${DISPATCH_CMD} quarantine${flag}`,
              async: false,
            },
          ],
        },
      ],
      Stop: [
        {
          matcher: '.*',
          hooks: [
            {
              type: 'command',
              command: `${DISPATCH_CMD} completion-gate${flag}`,
              async: false,
              timeout: STOP_GATE_TIMEOUT_SECONDS,
            },
          ],
        },
      ],
    },
  };
}

/**
 * Skills wired by presets — used by `rune hooks status` to verify skill existence.
 */
export const WIRED_SKILLS = ['preflight', 'sentinel', 'dependency-doctor', 'completion-gate', 'quarantine'];

/**
 * Detect if a hook command entry is Rune-managed.
 * Matches `npx [--yes] @rune-kit/rune hook-dispatch`, a bare `rune hook-dispatch`,
 * and tier `run-hook.cjs` commands. Rejects user commands that merely contain those words.
 *
 * @param {Object} entry — single hook entry { type, command, ... }
 */
export function isRuneManaged(entry) {
  if (!entry || typeof entry.command !== 'string') return false;
  return RUNE_DISPATCH_RE.test(entry.command) || RUNE_TIER_RE.test(entry.command);
}
