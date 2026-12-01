/**
 * OpenCode hooks adapter.
 *
 * OpenCode 2 has no settings-file hook list: hooks are a runtime plugin. Rune
 * therefore ships `.opencode/plugins/rune/index.ts` (v2 `Plugin.define` +
 * `ctx.tool.hook("execute.before"/"execute.after")` + `session.idle` events)
 * and, on OpenCode 1, `.opencode/plugin/rune.js` (v1 async-function plugin).
 * Both call `rune hook-dispatch <skill> --format opencode`, so the gate logic is
 * shared with every other runtime.
 *
 * `emit` also writes the rest of the native surfaces (agents, `/rune` command,
 * MCP/permission config, AGENTS.md block) via the same generator the compiler
 * uses, so `rune setup --platform opencode` and `rune init` agree byte-for-byte.
 *
 * Local plugins are auto-discovered from `.opencode/plugins/` (v2) and
 * `.opencode/plugin/` (v1); no settings JSON is touched. Uninstall removes only
 * Rune's plugin file and Rune-owned config keys, leaving user entries intact.
 */

import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  generateOpenCodeFiles,
  OPENCODE_CONFIG_PATH,
  OPENCODE_WIRED_SKILLS,
  opencodePaths,
  stripOpencodeConfig,
} from '../../lib/opencode-artifacts.js';
import { resolveOpenCodeVersion } from '../../lib/opencode-version.js';

export const id = 'opencode';

const RUNE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

export function detect(projectRoot) {
  return existsSync(path.join(projectRoot, '.opencode'));
}

/** Plugin paths that may exist from either major. */
function pluginCandidates(projectRoot) {
  return [opencodePaths(2).pluginPath, opencodePaths(1).pluginPath].map((rel) => path.join(projectRoot, rel));
}

/** Read the preset baked into the generated plugin. */
function pluginPreset(source) {
  if (/const GENTLE = false;/.test(source)) return 'strict';
  if (/const GENTLE = true;/.test(source)) return 'gentle';
  return null;
}

export async function emit({ preset, projectRoot, opencodeVersion }) {
  const version = resolveOpenCodeVersion({ flag: opencodeVersion });
  const versions = version === 1 ? [1] : [2];

  if (preset === 'off') return uninstall({ projectRoot });

  const generated = await generateOpenCodeFiles({
    runeRoot: RUNE_ROOT,
    outputRoot: projectRoot,
    version,
    preset,
  });

  const files = generated.map((file) => ({ path: path.join(projectRoot, file.path), content: file.content }));

  // A major switch leaves the other plugin flavour behind; remove it.
  for (const versionToClear of [1, 2].filter((v) => !versions.includes(v))) {
    const stale = path.join(projectRoot, opencodePaths(versionToClear).pluginPath);
    if (existsSync(stale)) files.push({ path: stale, content: null });
  }

  return {
    files,
    notes: [
      `OpenCode ${version} plugin written to ${opencodePaths(version).pluginPath} (${preset}). Local plugins load automatically — restart OpenCode if it was already running.`,
      'MCP entry points at `rune serve` (default http://127.0.0.1:8787/mcp) and reads `RUNE_KEY` from the environment.',
    ],
  };
}

export async function uninstall({ projectRoot }) {
  const files = [];
  for (const pluginPath of pluginCandidates(projectRoot)) {
    if (existsSync(pluginPath)) files.push({ path: pluginPath, content: null });
  }

  const configPath = path.join(projectRoot, OPENCODE_CONFIG_PATH);
  if (existsSync(configPath)) {
    const stripped = await stripConfigFile(configPath);
    files.push({ path: configPath, content: stripped });
  }

  return {
    files,
    notes: files.length === 0 ? ['no Rune-managed OpenCode files found'] : [],
  };
}

export async function status(projectRoot) {
  const pluginPath = pluginCandidates(projectRoot).find((p) => existsSync(p));
  if (!pluginPath) {
    return {
      installed: false,
      preset: null,
      wired: [],
      missing: [...OPENCODE_WIRED_SKILLS],
      notes: ['no Rune OpenCode plugin — run `rune hooks install --platform opencode`'],
    };
  }

  const source = await readFile(pluginPath, 'utf-8');
  return {
    installed: true,
    preset: pluginPreset(source),
    wired: [...OPENCODE_WIRED_SKILLS],
    missing: [],
    notes: [`plugin: ${path.relative(projectRoot, pluginPath).replaceAll('\\', '/')}`],
  };
}

/** Strip Rune keys from `.opencode/opencode.json`; null when nothing user-owned remains. */
async function stripConfigFile(configPath) {
  let parsed;
  try {
    parsed = JSON.parse(await readFile(configPath, 'utf-8'));
  } catch {
    // Never rewrite a config we cannot understand.
    return readFile(configPath, 'utf-8');
  }
  const stripped = stripOpencodeConfig(parsed);
  return stripped ? `${JSON.stringify(stripped, null, 2)}\n` : null;
}
