/**
 * Hooks adapter registry — per-platform emitters for `rune hooks install`.
 *
 * Each adapter exposes:
 *   - id: platform key (e.g. 'claude', 'cursor')
 *   - detect(projectRoot) → boolean  (presence of platform-specific dir)
 *   - emit({preset, projectRoot}) → Promise<{ files: [{path, content, mode?}], notes: string[] }>
 *   - uninstall({projectRoot}) → Promise<{ files: [{path, content|null, mode?}], notes: string[] }>
 *     (content = null means delete the file)
 *   - status(projectRoot) → Promise<{ installed: boolean, preset: string|null, wired: string[], missing: string[], notes: string[] }>
 *
 * The install command iterates adapters, calls emit, and writes files.
 * Adapters NEVER write files themselves — they return a plan.
 */

import * as antigravity from './antigravity.js';
import * as claude from './claude.js';
import * as codex from './codex.js';
import * as cursor from './cursor.js';
import * as gemini from './gemini.js';
import * as grok from './grok.js';
import * as opencode from './opencode.js';
import * as windsurf from './windsurf.js';

export const ADAPTERS = Object.freeze({
  claude,
  codex,
  cursor,
  windsurf,
  antigravity,
  grok,
  gemini,
  opencode,
});

export const PLATFORM_KEYS = Object.freeze(Object.keys(ADAPTERS));

export function getAdapter(id) {
  const adapter = ADAPTERS[id];
  if (!adapter) {
    throw new Error(`Unknown hooks platform: ${id}. Choose from: ${PLATFORM_KEYS.join(', ')}`);
  }
  return adapter;
}

/**
 * Auto-detect platforms present in the project. Returns ids with truthy detect().
 */
export function detectPlatforms(projectRoot) {
  return PLATFORM_KEYS.filter((id) => ADAPTERS[id].detect?.(projectRoot));
}

/**
 * Platform capability matrix — honest about what each can auto-fire.
 * Consumed by `rune hooks status` and docs.
 */
export const CAPABILITIES = Object.freeze({
  claude: {
    maturity: 'stable',
    preToolEdit: true,
    preToolBash: true,
    postToolEdit: true,
    stop: true,
    notes: 'Full hook parity — PreToolUse/PostToolUse/Stop all supported.',
  },
  codex: {
    maturity: 'stable',
    preToolEdit: true,
    preToolBash: true,
    postToolEdit: true,
    stop: true,
    notes: 'Native hooks via `.codex/hooks.json`; operator trust is required before first execution.',
  },
  cursor: {
    maturity: 'beta',
    preToolEdit: true,
    preToolBash: true,
    postToolEdit: true,
    stop: true,
    notes:
      'Native hooks via `.cursor/hooks.json` (preToolUse / postToolUse / stop, tool-filtered by matcher); each entry also carries a matcher group so Grok Build runs the same file. Trusted workspace required. Tier context rules stay `.mdc`.',
  },
  windsurf: {
    maturity: 'beta',
    preToolEdit: 'workflow',
    preToolBash: 'workflow',
    postToolEdit: false,
    stop: false,
    notes: 'Workflows fire on user command, not tool use. Cascade rules approximate auto-fire.',
  },
  antigravity: {
    maturity: 'beta',
    preToolEdit: true,
    preToolBash: true,
    postToolEdit: true,
    stop: true,
    notes:
      'Native hooks via `.agents/hooks.json` (App, CLI `agy`, IDE); PreToolUse answers `decision`. Tier rules go to `.agents/rules/`.',
  },
  grok: {
    maturity: 'beta',
    preToolEdit: true,
    preToolBash: true,
    postToolEdit: true,
    stop: true,
    notes:
      'Native hooks via `.grok/hooks/rune.json` (Claude-shaped schema); folder trust required; fail-open on errors.',
  },
  gemini: {
    maturity: 'beta',
    preToolEdit: true,
    preToolBash: true,
    postToolEdit: true,
    stop: true,
    notes:
      'Native hooks merged into `.gemini/settings.json` (BeforeTool / AfterTool / AfterAgent); Gemini asks to trust new project hooks. Tier entries not mapped yet.',
  },
  opencode: {
    maturity: 'beta',
    preToolEdit: true,
    preToolBash: true,
    postToolEdit: true,
    stop: true,
    notes:
      'Native hooks via the `.opencode/plugins/rune/` runtime plugin (v2 `Plugin.define`; v1 async plugin on OpenCode 1). Local plugins load automatically; restart OpenCode after install.',
  },
});
