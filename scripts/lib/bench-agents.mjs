// bench-agents — headless coding-agent adapters for scripts/bench.mjs.
//
// Each adapter knows how to (1) prepare an isolated home so the user's own
// global skills/plugins/hooks do not leak into the run, (2) add Rune for the
// "with" arm, (3) build the headless command, and (4) parse its JSON output.
// No API keys are read or passed: each CLI uses the login it already has.
//
//   grok   — default. Grok CLI (`grok -p --output-format json`). Verified on 1.0.104.
//   claude — optional. Claude Code (`claude -p --output-format json`), Rune via --plugin-dir.
//   codex  — optional. Codex CLI (`codex exec --json`), Rune via `rune init --platform codex`.

import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

function parseJsonLoose(stdout) {
  const text = String(stdout || '').trim();
  try {
    return JSON.parse(text);
  } catch {
    // Some CLIs print progress lines first; take the last line that parses.
    const lines = text.split('\n').reverse();
    for (const l of lines) {
      try {
        return JSON.parse(l);
      } catch {}
    }
  }
  return null;
}

/** Env vars that keep Grok from importing the user's Claude/Cursor/Codex config. */
export const GROK_IMPORT_FLAGS = ['CLAUDE', 'CURSOR', 'CODEX'].flatMap((src) =>
  ['SKILLS', 'HOOKS', 'MCPS', 'RULES', 'AGENTS'].map((k) => `GROK_${src}_${k}_ENABLED`),
);

export const grok = {
  name: 'grok',
  defaultModel: 'grok-4.7-build-fast',
  bin(env = process.env) {
    if (env.RUNE_BENCH_GROK_BIN) return env.RUNE_BENCH_GROK_BIN;
    const local = path.join(homedir(), '.grok', 'bin', process.platform === 'win32' ? 'grok.exe' : 'grok');
    return existsSync(local) ? local : 'grok';
  },
  /** Isolated home: no user plugins/skills/hooks; auth file shared read-only by path. */
  isolatedEnv(home, env = process.env) {
    const out = { ...env, GROK_HOME: home, HOME: home, USERPROFILE: home };
    out.GROK_AUTH_PATH = env.RUNE_BENCH_GROK_AUTH || env.GROK_AUTH_PATH || path.join(homedir(), '.grok', 'auth.json');
    for (const k of GROK_IMPORT_FLAGS) out[k] = '0';
    return out;
  },
  /** Commands that add Rune to the isolated home (with-Rune arm). */
  installRune(runeDir) {
    return [{ args: ['plugin', 'install', runeDir, '--trust'] }];
  },
  /** `grok mcp add` args registering a stdio MCP server in the (isolated) user config. */
  mcpAdd({ name, bin, env = {} }) {
    return [
      'mcp',
      'add',
      '--scope',
      'user',
      ...Object.entries(env).flatMap(([k, v]) => ['-e', `${k}=${v}`]),
      name,
      bin,
    ];
  },
  command({ promptFile, cwd, model, maxTurns }) {
    return [
      '--prompt-file',
      promptFile,
      '--output-format',
      'json',
      '--always-approve',
      '--no-memory',
      '--max-turns',
      String(maxTurns),
      '--cwd',
      cwd,
      '-m',
      model || this.defaultModel,
    ];
  },
  parse(stdout) {
    const j = parseJsonLoose(stdout);
    if (!j) return null;
    const u = j.usage || {};
    return {
      tokens: num(u.total_tokens) ?? (num(u.input_tokens) ?? 0) + (num(u.output_tokens) ?? 0),
      inputTokens: num(u.input_tokens),
      outputTokens: num(u.output_tokens),
      costUsd: num(j.total_cost_usd),
      turns: num(j.num_turns),
      stopReason: j.stopReason ?? j.stop_reason ?? null,
      text: typeof j.text === 'string' ? j.text : (j.result ?? ''),
    };
  },
};

export const claude = {
  name: 'claude',
  defaultModel: null,
  bin(env = process.env) {
    return env.RUNE_BENCH_CLAUDE_BIN || (process.platform === 'win32' ? 'claude.cmd' : 'claude');
  },
  isolatedEnv(_home, env = process.env) {
    // Claude keeps its login in the real home; isolation is per-project instead
    // (fresh temp dir, no user plugins unless --plugin-dir is passed).
    return { ...env };
  },
  installRune() {
    return [];
  },
  command({ prompt, model, maxTurns, withRune, runeDir }) {
    return [
      '-p',
      prompt,
      '--output-format',
      'json',
      '--max-turns',
      String(maxTurns),
      '--dangerously-skip-permissions',
      ...(withRune ? ['--plugin-dir', runeDir] : []),
      ...(model ? ['--model', model] : []),
    ];
  },
  parse(stdout) {
    const j = parseJsonLoose(stdout);
    if (!j) return null;
    const u = j.usage || {};
    const tokens =
      (num(u.input_tokens) ?? 0) +
      (num(u.output_tokens) ?? 0) +
      (num(u.cache_read_input_tokens) ?? 0) +
      (num(u.cache_creation_input_tokens) ?? 0);
    return {
      tokens,
      inputTokens: num(u.input_tokens),
      outputTokens: num(u.output_tokens),
      costUsd: num(j.total_cost_usd),
      turns: num(j.num_turns),
      stopReason: j.subtype ?? null,
      text: j.result ?? '',
    };
  },
};

export const codex = {
  name: 'codex',
  defaultModel: null,
  bin(env = process.env) {
    return env.RUNE_BENCH_CODEX_BIN || (process.platform === 'win32' ? 'codex.cmd' : 'codex');
  },
  isolatedEnv(_home, env = process.env) {
    return { ...env };
  },
  /** Codex reads Rune from the project (AGENTS.md + .codex/), so it is set up in the work dir. */
  installRuneInWorkdir(runeDir) {
    return [
      {
        bin: process.execPath,
        args: [path.join(runeDir, 'compiler', 'bin', 'rune.js'), 'init', '--platform', 'codex', '--yes'],
      },
    ];
  },
  installRune() {
    return [];
  },
  command({ prompt, cwd, model }) {
    return [
      'exec',
      '--json',
      '--skip-git-repo-check',
      '--full-auto',
      '-C',
      cwd,
      ...(model ? ['-m', model] : []),
      prompt,
    ];
  },
  parse(stdout) {
    // JSONL event stream; usage arrives on turn.completed events.
    let input = 0;
    let output = 0;
    let turns = 0;
    let text = '';
    let seen = false;
    for (const line of String(stdout || '').split('\n')) {
      let e;
      try {
        e = JSON.parse(line);
      } catch {
        continue;
      }
      seen = true;
      if (e.type === 'turn.completed' && e.usage) {
        turns++;
        input += num(e.usage.input_tokens) ?? 0;
        output += num(e.usage.output_tokens) ?? 0;
      }
      if (e.type === 'item.completed' && e.item?.type === 'agent_message') text = e.item.text || text;
    }
    if (!seen) return null;
    return {
      tokens: input + output,
      inputTokens: input,
      outputTokens: output,
      costUsd: null,
      turns,
      stopReason: null,
      text,
    };
  },
};

export const AGENTS = { grok, claude, codex };

export function getAgent(name = 'grok') {
  const a = AGENTS[name];
  if (!a) throw new Error(`unknown agent "${name}" (known: ${Object.keys(AGENTS).join(', ')})`);
  return a;
}
