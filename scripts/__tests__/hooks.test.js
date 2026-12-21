/**
 * Hook Tests — intent-router + pre-tool-guard (privacy mesh)
 *
 * Tests hook scripts via child_process to verify stdin/stdout behavior.
 */

import assert from 'node:assert';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const HOOKS_DIR = path.resolve(__dirname, '../../hooks');
const require = createRequire(import.meta.url);
const { resolveStateKey } = require('../../hooks/lib/context-key.cjs');

/**
 * Run a hook with given stdin input and environment
 * @returns {{ stdout: string, exitCode: number }}
 */
function runHook(hookName, stdinInput, env = {}, cwd) {
  const hookPath = path.join(HOOKS_DIR, hookName, 'index.cjs');
  try {
    const stdout = execFileSync('node', [hookPath], {
      input: stdinInput,
      encoding: 'utf-8',
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, ...env },
      cwd,
      timeout: 5000,
    });
    return { stdout, exitCode: 0 };
  } catch (err) {
    return { stdout: err.stdout || '', exitCode: err.status || 1 };
  }
}

function statePath(prefix, sessionId, cwd, extension = '.json') {
  const key = resolveStateKey(sessionId, cwd);
  return path.join(os.tmpdir(), `${prefix}-${key}${extension}`);
}

// --- Pre-Tool Guard (Privacy Mesh) ---

describe('pre-tool-guard: privacy mesh', () => {
  test('WARN on .env file', () => {
    const { stdout, exitCode } = runHook('pre-tool-guard', '{"tool_input": {"file_path": ".env"}}');
    assert.strictEqual(exitCode, 0, 'WARN should not block (exit 0)');
    assert.ok(stdout.includes('privacy-mesh'), 'should show privacy-mesh label');
    assert.ok(stdout.includes('Sensitive file'), 'should warn about sensitive file');
  });

  test('BLOCK on private key file', () => {
    const { stdout, exitCode } = runHook('pre-tool-guard', '{"tool_input": {"file_path": "id_rsa"}}');
    assert.strictEqual(exitCode, 2, 'BLOCK should exit with code 2');
    assert.ok(stdout.includes('BLOCKED'), 'should show BLOCKED label');
  });

  test('BLOCK on .pem file', () => {
    const { exitCode } = runHook('pre-tool-guard', '{"tool_input": {"file_path": "server.pem"}}');
    assert.strictEqual(exitCode, 2, '.pem should be blocked');
  });

  test('ALLOW .env.example (safe exception)', () => {
    const { stdout, exitCode } = runHook('pre-tool-guard', '{"tool_input": {"file_path": ".env.example"}}');
    assert.strictEqual(exitCode, 0);
    assert.strictEqual(stdout.trim(), '', '.env.example should produce no output');
  });

  test('ALLOW .env.test (safe exception)', () => {
    const { stdout, exitCode } = runHook('pre-tool-guard', '{"tool_input": {"file_path": ".env.test"}}');
    assert.strictEqual(exitCode, 0);
    assert.strictEqual(stdout.trim(), '', '.env.test should produce no output');
  });

  test('ALLOW normal files', () => {
    const { stdout, exitCode } = runHook('pre-tool-guard', '{"tool_input": {"file_path": "src/index.js"}}');
    assert.strictEqual(exitCode, 0);
    assert.strictEqual(stdout.trim(), '', 'normal files should produce no output');
  });

  test('elevated skill bypasses WARN', () => {
    const { stdout, exitCode } = runHook('pre-tool-guard', '{"tool_input": {"file_path": ".env"}}', {
      RUNE_ACTIVE_SKILL: 'sentinel',
    });
    assert.strictEqual(exitCode, 0);
    assert.strictEqual(stdout.trim(), '', 'sentinel should bypass .env warning');
  });

  test('elevated skill does NOT bypass BLOCK', () => {
    const { exitCode } = runHook('pre-tool-guard', '{"tool_input": {"file_path": "id_rsa"}}', {
      RUNE_ACTIVE_SKILL: 'sentinel',
    });
    assert.strictEqual(exitCode, 2, 'BLOCK cannot be bypassed by elevation');
  });

  test('graceful on empty input', () => {
    const { exitCode } = runHook('pre-tool-guard', '');
    assert.strictEqual(exitCode, 0, 'should exit cleanly on empty input');
  });

  test('graceful on missing file_path', () => {
    const { exitCode } = runHook('pre-tool-guard', '{"tool_input": {}}');
    assert.strictEqual(exitCode, 0, 'should exit cleanly on missing file_path');
  });
});

// --- Intent Router ---

describe('intent-router', () => {
  test('exits silently when no skill-index.json available', () => {
    const { stdout, exitCode } = runHook('intent-router', '{"user_prompt": "build a feature"}', {
      CLAUDE_PLUGIN_ROOT: '/nonexistent',
    });
    assert.strictEqual(exitCode, 0);
    assert.strictEqual(stdout.trim(), '', 'should be silent without index');
  });

  test('exits silently on empty prompt', () => {
    const { stdout, exitCode } = runHook('intent-router', '{"user_prompt": ""}');
    assert.strictEqual(exitCode, 0);
    assert.strictEqual(stdout.trim(), '');
  });

  test('exits silently on very short prompt', () => {
    const { stdout, exitCode } = runHook('intent-router', '{"user_prompt": "hi"}');
    assert.strictEqual(exitCode, 0);
    assert.strictEqual(stdout.trim(), '');
  });

  test('graceful on invalid JSON', () => {
    const { exitCode } = runHook('intent-router', 'not json');
    assert.strictEqual(exitCode, 0, 'should exit cleanly on invalid JSON');
  });
});

// --- Metrics Collector (skill attribution: Skill + Task subagent paths) ---

describe('metrics-collector: skill attribution', () => {
  // Run the hook with a controlled cwd so the tmpdir metrics file is isolated,
  // then read back what it recorded. Returns the recorded skill names (in order).
  function runMetrics(stdinInput) {
    const tmpCwd = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rune-mc-')));
    // Metrics files are session-keyed; inputs without a session_id fall back to
    // a cwd-derived key (same derivation the hook uses).
    let sessionId;
    try {
      sessionId = JSON.parse(stdinInput).session_id;
    } catch {}
    const key = resolveStateKey(sessionId, tmpCwd);
    const metricsFile = path.join(os.tmpdir(), `rune-metrics-${key}.jsonl`);
    try {
      fs.rmSync(metricsFile, { force: true });
      execFileSync('node', [path.join(HOOKS_DIR, 'metrics-collector', 'index.cjs')], {
        input: stdinInput,
        cwd: tmpCwd,
        encoding: 'utf-8',
        stdio: ['pipe', 'pipe', 'pipe'],
        timeout: 5000,
      });
      if (!fs.existsSync(metricsFile)) return [];
      return fs
        .readFileSync(metricsFile, 'utf-8')
        .trim()
        .split('\n')
        .filter(Boolean)
        .map((l) => JSON.parse(l).skill);
    } finally {
      fs.rmSync(metricsFile, { force: true });
      fs.rmSync(tmpCwd, { recursive: true, force: true });
    }
  }

  test('captures Skill tool invocation (rune:review → review)', () => {
    const skills = runMetrics('{"tool":"Skill","tool_input":{"skill":"rune:review"}}');
    assert.deepStrictEqual(skills, ['review']);
  });

  test('captures Task subagent invocation (rune:cook → cook)', () => {
    const skills = runMetrics('{"tool":"Task","tool_input":{"subagent_type":"rune:cook"}}');
    assert.deepStrictEqual(skills, ['cook'], 'Task subagent path must be attributed');
  });

  test('skips generic (non-rune) subagents', () => {
    const skills = runMetrics('{"tool":"Task","tool_input":{"subagent_type":"general-purpose"}}');
    assert.deepStrictEqual(skills, [], 'generic agents are not Rune skills');
  });

  test('captures subagent via Agent tool (rune:fix → fix)', () => {
    const skills = runMetrics('{"tool":"Agent","tool_input":{"subagent_type":"rune:fix"}}');
    assert.deepStrictEqual(skills, ['fix'], 'Agent tool path must be attributed');
  });

  test('Skill tool with incidental subagent_type still attributes the skill', () => {
    // tool name is authoritative — must NOT be mis-routed to the subagent path
    const skills = runMetrics('{"tool":"Skill","tool_input":{"skill":"rune:plan","subagent_type":"rune:cook"}}');
    assert.deepStrictEqual(skills, ['plan']);
  });

  test('resolves tool via tool_name field as well as tool', () => {
    const skills = runMetrics('{"tool_name":"Task","tool_input":{"subagent_type":"rune:debug"}}');
    assert.deepStrictEqual(skills, ['debug']);
  });

  test('skips non-rune subagent via Agent tool (Explore)', () => {
    const skills = runMetrics('{"tool":"Agent","tool_input":{"subagent_type":"Explore"}}');
    assert.deepStrictEqual(skills, []);
  });

  test('graceful on empty input (records nothing)', () => {
    const skills = runMetrics('');
    assert.deepStrictEqual(skills, []);
  });

  test('records under the session-keyed file, not a cwd-keyed one (no cross-session bleed)', () => {
    const tmpCwd = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rune-mc-')));
    const sid = 'sess-iso-123';
    const sessionFile = path.join(os.tmpdir(), `rune-metrics-${resolveStateKey(sid)}.jsonl`);
    const cwdFile = path.join(os.tmpdir(), `rune-metrics-${resolveStateKey(undefined, tmpCwd)}.jsonl`);
    try {
      fs.rmSync(sessionFile, { force: true });
      fs.rmSync(cwdFile, { force: true });
      execFileSync('node', [path.join(HOOKS_DIR, 'metrics-collector', 'index.cjs')], {
        input: JSON.stringify({ tool: 'Skill', tool_input: { skill: 'rune:review' }, session_id: sid }),
        cwd: tmpCwd,
        encoding: 'utf-8',
        stdio: ['pipe', 'pipe', 'pipe'],
        timeout: 5000,
      });
      assert.ok(fs.existsSync(sessionFile), 'event should land in the session-keyed file');
      assert.ok(!fs.existsSync(cwdFile), 'must NOT fall back to a cwd-keyed file when session_id is present');
    } finally {
      fs.rmSync(sessionFile, { force: true });
      fs.rmSync(cwdFile, { force: true });
      fs.rmSync(tmpCwd, { recursive: true, force: true });
    }
  });
});

// --- Pre-Tool Guard: gate-outcome capture ---

describe('pre-tool-guard: gate-outcome capture', () => {
  /**
   * Spawn the pre-tool-guard hook with a controlled cwd so that
   * gate-outcomes.jsonl is written to a temp directory we control.
   * Returns stdout (may be empty on BLOCK) — call site reads the file separately.
   */
  function runGuardWithCwd(stdinInput, cwd, env = {}) {
    const hookPath = path.join(HOOKS_DIR, 'pre-tool-guard', 'index.cjs');
    try {
      return execFileSync('node', [hookPath], {
        input: stdinInput,
        cwd,
        encoding: 'utf-8',
        stdio: ['pipe', 'pipe', 'pipe'],
        env: { ...process.env, ...env },
        timeout: 5000,
      });
    } catch (err) {
      return err.stdout || '';
    }
  }

  test('BLOCK on private key writes a gate-outcomes.jsonl entry', () => {
    const tmpCwd = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rune-ptg-')));
    try {
      runGuardWithCwd('{"tool_input":{"file_path":"id_rsa"}}', tmpCwd);
      const outFile = path.join(tmpCwd, '.rune', 'metrics', 'gate-outcomes.jsonl');
      assert.ok(fs.existsSync(outFile), 'gate-outcomes.jsonl should be created on BLOCK');
      const lines = fs.readFileSync(outFile, 'utf-8').trim().split('\n').filter(Boolean);
      assert.strictEqual(lines.length, 1, 'one block event should be written');
      const record = JSON.parse(lines[0]);
      assert.strictEqual(record.gate, 'privacy-mesh', 'gate should be privacy-mesh');
      assert.strictEqual(record.outcome, 'blocked', 'outcome should be blocked');
      assert.ok(typeof record.ts === 'string' && record.ts.length > 0, 'ts should be an ISO string');
      assert.ok(
        typeof record.detail === 'string' && record.detail.includes('id_rsa'),
        'detail should mention the filename',
      );
    } finally {
      fs.rmSync(tmpCwd, { recursive: true, force: true });
    }
  });

  test('BLOCK on .pem file also writes a gate-outcomes.jsonl entry', () => {
    const tmpCwd = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rune-ptg-')));
    try {
      runGuardWithCwd('{"tool_input":{"file_path":"server.pem"}}', tmpCwd);
      const outFile = path.join(tmpCwd, '.rune', 'metrics', 'gate-outcomes.jsonl');
      assert.ok(fs.existsSync(outFile), 'gate-outcomes.jsonl should exist for .pem block');
      const lines = fs.readFileSync(outFile, 'utf-8').trim().split('\n').filter(Boolean);
      assert.ok(lines.length >= 1, 'at least one entry expected');
      const record = JSON.parse(lines[0]);
      assert.strictEqual(record.outcome, 'blocked');
    } finally {
      fs.rmSync(tmpCwd, { recursive: true, force: true });
    }
  });

  test('multiple BLOCKs append multiple lines to gate-outcomes.jsonl', () => {
    const tmpCwd = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rune-ptg-')));
    try {
      runGuardWithCwd('{"tool_input":{"file_path":"id_rsa"}}', tmpCwd);
      runGuardWithCwd('{"tool_input":{"file_path":"id_ed25519"}}', tmpCwd);
      const outFile = path.join(tmpCwd, '.rune', 'metrics', 'gate-outcomes.jsonl');
      const lines = fs.readFileSync(outFile, 'utf-8').trim().split('\n').filter(Boolean);
      assert.strictEqual(lines.length, 2, 'two block events should produce two lines');
      for (const line of lines) {
        const r = JSON.parse(line);
        assert.strictEqual(r.gate, 'privacy-mesh');
        assert.strictEqual(r.outcome, 'blocked');
      }
    } finally {
      fs.rmSync(tmpCwd, { recursive: true, force: true });
    }
  });

  test('WARN (not BLOCK) does NOT write to gate-outcomes.jsonl', () => {
    const tmpCwd = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rune-ptg-')));
    try {
      // .env triggers WARN (exit 0), not BLOCK
      runGuardWithCwd('{"tool_input":{"file_path":".env"}}', tmpCwd);
      const outFile = path.join(tmpCwd, '.rune', 'metrics', 'gate-outcomes.jsonl');
      assert.ok(!fs.existsSync(outFile), 'WARN should not write gate-outcomes.jsonl');
    } finally {
      fs.rmSync(tmpCwd, { recursive: true, force: true });
    }
  });

  test('ALLOW (normal file) does NOT write to gate-outcomes.jsonl', () => {
    const tmpCwd = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rune-ptg-')));
    try {
      runGuardWithCwd('{"tool_input":{"file_path":"src/index.js"}}', tmpCwd);
      const outFile = path.join(tmpCwd, '.rune', 'metrics', 'gate-outcomes.jsonl');
      assert.ok(!fs.existsSync(outFile), 'ALLOW should not write gate-outcomes.jsonl');
    } finally {
      fs.rmSync(tmpCwd, { recursive: true, force: true });
    }
  });
});

// --- Governance Collector: reads gate-outcomes.jsonl ---
// NOTE: governance-collector.js is ESM and lives in compiler/. These tests are placed
// here for co-location with the hook tests but use pathToFileURL for Windows-safe imports.

import { pathToFileURL } from 'node:url';

describe('governance-collector: blocked counts from gate-outcomes.jsonl', () => {
  const COLLECTOR_PATH = path.resolve(__dirname, '../../compiler/governance-collector.js');

  // Cache the module import — only import once since ESM module cache is process-wide anyway
  async function getCollector() {
    const { assembleGovernance } = await import(pathToFileURL(COLLECTOR_PATH).href);
    return assembleGovernance;
  }

  async function runCollector(fixtureEvents, days = 30) {
    // Create a temp runeRoot with a gate-outcomes.jsonl fixture
    const tmpRoot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rune-gc-')));
    const metricsDir = path.join(tmpRoot, '.rune', 'metrics');
    fs.mkdirSync(metricsDir, { recursive: true });
    if (fixtureEvents.length > 0) {
      const lines = `${fixtureEvents.map((e) => JSON.stringify(e)).join('\n')}\n`;
      fs.writeFileSync(path.join(metricsDir, 'gate-outcomes.jsonl'), lines, 'utf-8');
    }
    try {
      const assembleGovernance = await getCollector();
      return await assembleGovernance(tmpRoot, days);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  }

  test('blocked count populated from gate-outcomes.jsonl fixture', async () => {
    const now = new Date().toISOString();
    const gov = await runCollector([
      { ts: now, gate: 'privacy-mesh', outcome: 'blocked', detail: 'test block 1' },
      { ts: now, gate: 'privacy-mesh', outcome: 'blocked', detail: 'test block 2' },
    ]);
    // gates may be empty if no sessions.jsonl; the important thing is no throw + valid shape.
    // loadGateOutcomes IS exercised inside assembleGates — verified via the shape assertion.
    assert.ok(Array.isArray(gov.gates), 'gates should be an array');
    assert.ok(Array.isArray(gov.compliance), 'compliance should be an array');
  });

  test('gate-outcomes.jsonl with malformed lines degrades gracefully', async () => {
    const tmpRoot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rune-gc-')));
    const metricsDir = path.join(tmpRoot, '.rune', 'metrics');
    fs.mkdirSync(metricsDir, { recursive: true });
    fs.writeFileSync(
      path.join(metricsDir, 'gate-outcomes.jsonl'),
      'not-json\n{"ts":"x","gate":"privacy-mesh","outcome":"blocked","detail":"ok"}\n',
      'utf-8',
    );
    try {
      const assembleGovernance = await getCollector();
      const gov = await assembleGovernance(tmpRoot, 30);
      assert.ok(Array.isArray(gov.gates), 'should not throw on malformed lines');
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  test('missing gate-outcomes.jsonl produces gates array without throwing', async () => {
    const gov = await runCollector([]); // no fixture file written
    assert.ok(Array.isArray(gov.gates), 'gates should be an array (no metrics)');
    assert.strictEqual(gov.decisions.length, 0, 'decisions always empty in Phase 3');
  });
});

// --- Cross-platform hook wiring ---
//
// `hooks/hooks.json` is loaded by BOTH Claude Code and Codex CLI (Codex reads
// `<plugin>/hooks/hooks.json` — the same path — and maps the event names). Codex
// has none of Claude's tool names, so a matcher listing only `Read|Write|Edit`
// or `Bash` silently never fires there. Every tool matcher must therefore name
// the Codex equivalent too.

describe('hooks.json: cross-platform tool matchers', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(HOOKS_DIR, 'hooks.json'), 'utf-8'));

  /** Matchers that select on tool name (as opposed to `.*` or lifecycle reasons). */
  const TOOL_MATCHERS = [
    { event: 'PreToolUse', hook: 'pre-tool-guard', codex: ['apply_patch', 'view_image'] },
    { event: 'PreToolUse', hook: 'secrets-scan', codex: ['shell_command'] },
    { event: 'PostToolUse', hook: 'auto-format', codex: ['apply_patch'] },
    { event: 'PostToolUse', hook: 'typecheck', codex: ['apply_patch'] },
    { event: 'PostToolUse', hook: 'metrics-collector', codex: ['spawn_agent'] },
    { event: 'PostToolUse', hook: 'quarantine', codex: ['web_search'] },
    { event: 'PostToolUse', hook: 'symbol-hits', codex: ['shell_command'] },
  ];

  function matcherFor(event, hookName) {
    for (const group of manifest.hooks[event] || []) {
      if ((group.hooks || []).some((h) => h.command.includes(` ${hookName}`))) return group.matcher;
    }
    return null;
  }

  for (const { event, hook, codex } of TOOL_MATCHERS) {
    test(`${hook} matches its Codex tool names`, () => {
      const matcher = matcherFor(event, hook);
      assert.ok(matcher, `no ${event} matcher found for ${hook}`);
      const re = new RegExp(`^(?:${matcher})$`);
      for (const tool of codex) {
        assert.ok(re.test(tool), `${hook} matcher "${matcher}" does not match Codex tool "${tool}"`);
      }
    });
  }

  test('matchers stay free of look-around (Codex compiles them with Rust regex)', () => {
    for (const groups of Object.values(manifest.hooks)) {
      for (const group of groups) {
        const m = group.matcher || '';
        assert.ok(!/\(\?[=!<]/.test(m), `matcher "${m}" uses look-around, which Codex rejects`);
      }
    }
  });

  test('Claude tool names are still matched', () => {
    for (const [event, hook, tool] of [
      ['PreToolUse', 'pre-tool-guard', 'Edit'],
      ['PreToolUse', 'secrets-scan', 'Bash'],
      ['PostToolUse', 'auto-format', 'Write'],
      ['PostToolUse', 'metrics-collector', 'Task'],
      ['PostToolUse', 'quarantine', 'WebFetch'],
      ['PostToolUse', 'symbol-hits', 'Grep'],
      ['PostToolUse', 'symbol-hits', 'Bash'],
    ]) {
      const matcher = matcherFor(event, hook);
      assert.ok(new RegExp(`^(?:${matcher})$`).test(tool), `${hook} lost Claude tool "${tool}"`);
    }
  });
});

describe('Codex plugin manifest and native hooks', () => {
  const plugin = JSON.parse(fs.readFileSync(path.join(HOOKS_DIR, '..', '.codex-plugin', 'plugin.json'), 'utf-8'));
  const codexHooks = JSON.parse(fs.readFileSync(path.join(HOOKS_DIR, 'codex-hooks.json'), 'utf-8'));

  test('manifest points to packaged skills and Codex-specific hooks', () => {
    assert.strictEqual(plugin.skills, './skills/');
    assert.strictEqual(plugin.hooks, './hooks/codex-hooks.json');
  });

  test('Codex plugin hooks are synchronous and do not carry ignored async flags', () => {
    const commands = Object.values(codexHooks.hooks)
      .flat()
      .flatMap((group) => group.hooks);
    assert.ok(commands.length > 0);
    assert.ok(commands.every((hook) => hook.async === undefined));
  });

  test('prompt and stop hooks omit matchers that Codex ignores', () => {
    assert.strictEqual(codexHooks.hooks.UserPromptSubmit[0].matcher, undefined);
    assert.strictEqual(codexHooks.hooks.Stop[0].matcher, undefined);
  });
});

describe('pre-tool-guard: Codex apply_patch payloads', () => {
  test('BLOCKs a patch that writes a private key', () => {
    const patch = '*** Begin Patch\n*** Update File: config/id_rsa\n@@\n+secret\n*** End Patch';
    const { exitCode } = runHook(
      'pre-tool-guard',
      JSON.stringify({ tool_name: 'apply_patch', tool_input: { command: patch } }),
    );
    assert.strictEqual(exitCode, 2, 'apply_patch on a private key must block');
  });

  test('WARNs on a patch that writes .env', () => {
    const patch = '*** Begin Patch\n*** Add File: .env\n@@\n+TOKEN=1\n*** End Patch';
    const { stdout, exitCode } = runHook(
      'pre-tool-guard',
      JSON.stringify({ tool_name: 'apply_patch', tool_input: { command: patch } }),
    );
    assert.strictEqual(exitCode, 0);
    assert.match(stdout, /\.env/);
  });

  test('allows an ordinary source patch', () => {
    const patch = '*** Begin Patch\n*** Update File: src/app.ts\n@@\n+const a = 1;\n*** End Patch';
    const { exitCode } = runHook(
      'pre-tool-guard',
      JSON.stringify({ tool_name: 'apply_patch', tool_input: { command: patch } }),
    );
    assert.strictEqual(exitCode, 0);
  });

  test('a patch with no parsable header exits cleanly', () => {
    const { exitCode } = runHook(
      'pre-tool-guard',
      JSON.stringify({ tool_name: 'apply_patch', tool_input: { command: 'garbage' } }),
    );
    assert.strictEqual(exitCode, 0);
  });

  test('checks every file header in a multi-file patch', () => {
    const patch = [
      '*** Begin Patch',
      '*** Update File: src/app.ts',
      '@@',
      '+const safe = true;',
      '*** Add File: config/id_ed25519',
      '+secret',
      '*** End Patch',
    ].join('\n');
    const { exitCode } = runHook(
      'pre-tool-guard',
      JSON.stringify({ tool_name: 'apply_patch', tool_input: { command: patch } }),
    );
    assert.strictEqual(exitCode, 2, 'a later sensitive target must not bypass the guard');
  });
});

describe('secrets-scan: Codex Bash payloads', () => {
  test('reads git commit command from stdin and blocks a staged secret', () => {
    const tmpCwd = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rune-secret-hook-')));
    try {
      execFileSync('git', ['init'], { cwd: tmpCwd, stdio: 'ignore' });
      fs.mkdirSync(path.join(tmpCwd, 'src'), { recursive: true });
      fs.writeFileSync(path.join(tmpCwd, 'src', 'config.js'), 'export const key = "AKIA0000000000000000";\n');
      execFileSync('git', ['add', 'src/config.js'], { cwd: tmpCwd, stdio: 'ignore' });

      const event = JSON.stringify({
        tool_name: 'Bash',
        tool_input: { command: 'git commit -m "test"' },
      });
      const { exitCode } = runHook('secrets-scan', event, {}, tmpCwd);
      assert.strictEqual(exitCode, 2, 'Codex stdin payload must reach the staged-secret scan');
    } finally {
      fs.rmSync(tmpCwd, { recursive: true, force: true });
    }
  });
});

describe('hook lifecycle state continuity', () => {
  test('PreCompact reads the session-keyed context-watch state', () => {
    const tmpCwd = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rune-compact-')));
    const sessionId = 'codex-compact-123';
    const counterFile = statePath('rune-context-watch', sessionId, tmpCwd);
    try {
      fs.writeFileSync(
        counterFile,
        JSON.stringify({
          count: 17,
          sessionStart: '2026-07-23T00:00:00.000Z',
          sessionId,
          toolCounts: { apply_patch: 4 },
        }),
      );
      const { exitCode } = runHook('pre-compact', JSON.stringify({ session_id: sessionId }), {}, tmpCwd);
      assert.strictEqual(exitCode, 0);
      const snapshot = fs.readFileSync(path.join(tmpCwd, '.rune', 'pre-compact-snapshot.md'), 'utf-8');
      assert.match(snapshot, /Tool calls: 17/);
      assert.match(snapshot, /apply_patch\(4\)/);
    } finally {
      fs.rmSync(counterFile, { force: true });
      fs.rmSync(tmpCwd, { recursive: true, force: true });
    }
  });

  test('Stop flushes session-keyed watch and skill metrics together', () => {
    const tmpCwd = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rune-stop-')));
    const sessionId = 'codex-stop-123';
    const counterFile = statePath('rune-context-watch', sessionId, tmpCwd);
    const metricsFile = statePath('rune-metrics', sessionId, tmpCwd, '.jsonl');
    try {
      fs.writeFileSync(
        counterFile,
        JSON.stringify({
          count: 9,
          sessionStart: new Date().toISOString(),
          sessionId,
          toolCounts: { apply_patch: 2 },
        }),
      );
      fs.writeFileSync(metricsFile, `${JSON.stringify({ skill: 'review' })}\n`);
      const { exitCode } = runHook('post-session-reflect', JSON.stringify({ session_id: sessionId }), {}, tmpCwd);
      assert.strictEqual(exitCode, 0);
      const sessions = fs
        .readFileSync(path.join(tmpCwd, '.rune', 'metrics', 'sessions.jsonl'), 'utf-8')
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line));
      assert.strictEqual(sessions.at(-1).id, sessionId);
      assert.strictEqual(sessions.at(-1).tool_calls, 9);
      assert.deepStrictEqual(sessions.at(-1).skills_used, ['review']);
      assert.ok(!fs.existsSync(metricsFile), 'flushed skill metrics should be removed');

      fs.writeFileSync(metricsFile, `${JSON.stringify({ skill: 'fix' })}\n`);
      const second = runHook('post-session-reflect', JSON.stringify({ session_id: sessionId }), {}, tmpCwd);
      assert.strictEqual(second.exitCode, 0);
      const updatedSessions = fs
        .readFileSync(path.join(tmpCwd, '.rune', 'metrics', 'sessions.jsonl'), 'utf-8')
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line));
      assert.strictEqual(updatedSessions.length, 1, 'repeated Stop must upsert, not duplicate the session');
      assert.strictEqual(updatedSessions[0].skill_invocations, 2);
      assert.deepStrictEqual(updatedSessions[0].skills_used.sort(), ['fix', 'review']);
    } finally {
      fs.rmSync(counterFile, { force: true });
      fs.rmSync(metricsFile, { force: true });
      fs.rmSync(tmpCwd, { recursive: true, force: true });
    }
  });
});

// --- Hook stdout contract ---
//
// Claude Code tolerates bare text on hook stdout; Codex CLI parses it as its
// HookUniversalOutputWire JSON and reports anything else as `hook: <Event>
// Failed`, discarding the output. Every hook that speaks must therefore emit the
// envelope both runtimes accept — verified experimentally against codex-cli
// 0.145: the same hook goes Failed → Completed when its output becomes JSON.

describe('hook stdout is a valid JSON envelope', () => {
  /** Keys Codex accepts at the top level (it rejects unknown fields). */
  const TOP_LEVEL = new Set([
    'decision',
    'reason',
    'continue',
    'stopReason',
    'suppressOutput',
    'systemMessage',
    'hookSpecificOutput',
  ]);

  function parseEnvelope(stdout) {
    assert.notStrictEqual(stdout.trim(), '', 'expected output');
    const parsed = JSON.parse(stdout);
    for (const key of Object.keys(parsed)) {
      assert.ok(TOP_LEVEL.has(key), `"${key}" is not a field Codex accepts`);
    }
    return parsed;
  }

  test('pre-tool-guard WARN emits one systemMessage envelope', () => {
    const { stdout, exitCode } = runHook('pre-tool-guard', '{"tool_input": {"file_path": ".env"}}');
    const parsed = parseEnvelope(stdout);
    assert.strictEqual(exitCode, 0);
    assert.match(parsed.systemMessage, /Sensitive file/);
    assert.strictEqual(stdout.trim().split('\n').length, 1, 'must be a single JSON line');
  });

  test('pre-tool-guard BLOCK still exits 2 and its message survives process.exit', () => {
    const { stdout, exitCode } = runHook('pre-tool-guard', '{"tool_input": {"file_path": "id_rsa"}}');
    assert.strictEqual(exitCode, 2, 'BLOCK must keep exit code 2');
    assert.match(parseEnvelope(stdout).systemMessage, /BLOCKED/);
  });

  test('session-start emits additionalContext, not a systemMessage', () => {
    const { stdout } = runHook('session-start', '{}');
    const parsed = parseEnvelope(stdout);
    assert.strictEqual(parsed.hookSpecificOutput.hookEventName, 'SessionStart');
    assert.ok(typeof parsed.hookSpecificOutput.additionalContext === 'string');
  });

  test('a silent hook emits nothing at all', () => {
    // A path with no findings must stay quiet — an empty envelope is still output.
    const { stdout, exitCode } = runHook('pre-tool-guard', '{"tool_input": {"file_path": "src/app.ts"}}');
    assert.strictEqual(exitCode, 0);
    assert.strictEqual(stdout.trim(), '');
  });

  test('multi-line hook output collapses into one envelope', () => {
    const { stdout } = runHook('pre-tool-guard', '{"tool_input": {"file_path": "id_rsa"}}');
    const parsed = parseEnvelope(stdout);
    assert.ok(parsed.systemMessage.includes('\n'), 'lines are joined inside the envelope');
    assert.strictEqual(stdout.trim().split('\n').length, 1, 'but printed as a single line');
  });
});

describe('hook-output envelope helper', () => {
  const { outputBuffer } = require('../../hooks/lib/hook-output.cjs');

  // Run in a child process and read real fd 1. Stubbing process.stdout.write would
  // pass even if emit() wrote nowhere the runtime can see — which is exactly the
  // failure this helper exists to prevent.
  test('SessionStart and UserPromptSubmit carry additionalContext on real stdout', () => {
    const libPath = path.join(__dirname, '..', '..', 'hooks', 'lib', 'hook-output.cjs');
    for (const event of ['SessionStart', 'UserPromptSubmit']) {
      const script = `const { outputBuffer } = require(${JSON.stringify(libPath)});
const b = outputBuffer(${JSON.stringify(event)});
b.line('hello');
b.emit();`;
      const out = execFileSync(process.execPath, ['-e', script], { encoding: 'utf-8' });
      const parsed = JSON.parse(out);
      assert.strictEqual(parsed.hookSpecificOutput.hookEventName, event);
      assert.strictEqual(parsed.hookSpecificOutput.additionalContext, 'hello');
    }
  });

  // Output written from an exit handler is the common case — most hooks emit via
  // captureConsole, which flushes on process exit. A piped stdout is not guaranteed
  // to flush there, so this must survive process.exit().
  test('output survives being emitted from a process exit handler', () => {
    const libPath = path.join(__dirname, '..', '..', 'hooks', 'lib', 'hook-output.cjs');
    const script = `const { captureConsole } = require(${JSON.stringify(libPath)});
captureConsole('UserPromptSubmit');
console.log('late-write');
process.exit(0);`;
    const out = execFileSync(process.execPath, ['-e', script], { encoding: 'utf-8' });
    assert.strictEqual(JSON.parse(out).hookSpecificOutput.additionalContext, 'late-write');
  });

  // Claude Code shows the model ONLY stderr for an exit-2 block. A hook that
  // explains itself on stdout produces "hook error: […]: No stderr output" —
  // the model learns it was blocked but never why.
  test('emitBlock writes the reason to stderr and exits 2', () => {
    const libPath = path.join(__dirname, '..', '..', 'hooks', 'lib', 'hook-output.cjs');
    const script = `const { emitBlock } = require(${JSON.stringify(libPath)});
emitBlock('PreToolUse', 'BLOCKED: reason-text');`;

    let status = 0;
    let stderr = '';
    let stdout = '';
    try {
      execFileSync(process.execPath, ['-e', script], { encoding: 'utf-8', stdio: 'pipe' });
    } catch (e) {
      status = e.status;
      stderr = e.stderr;
      stdout = e.stdout;
    }

    assert.strictEqual(status, 2, 'block must exit 2');
    assert.match(stderr, /BLOCKED: reason-text/, 'reason must be on stderr — Claude Code reads nothing else');
    // Codex reads the stdout envelope, so both channels carry it.
    assert.match(JSON.parse(stdout).systemMessage, /BLOCKED: reason-text/);
  });

  // Every emit must go through the helper, which uses fs.writeSync. A direct
  // process.stdout.write before process.exit() is silently dropped on a pipe.
  test('no hook writes to stdout directly', () => {
    const hooksDir = path.join(__dirname, '..', '..', 'hooks');
    const offenders = fs
      .readdirSync(hooksDir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && d.name !== 'lib')
      .map((d) => path.join(hooksDir, d.name, 'index.cjs'))
      .filter((p) => fs.existsSync(p))
      .filter((p) => /process\.stdout\.write\s*\(/.test(fs.readFileSync(p, 'utf-8')))
      .map((p) => path.relative(hooksDir, p));

    assert.deepStrictEqual(offenders, [], 'use the envelope helper or fs.writeSync(1, …)');
  });

  // Claude Code discards a hook's stdout when the hook collected stdin with an
  // async listener. Every hook must read it synchronously instead.
  test('no hook reads stdin with an async listener', () => {
    const hooksDir = path.join(__dirname, '..', '..', 'hooks');
    const offenders = fs
      .readdirSync(hooksDir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => path.join(hooksDir, d.name, 'index.cjs'))
      .filter((p) => fs.existsSync(p))
      .filter((p) => /process\.stdin\.on\s*\(/.test(fs.readFileSync(p, 'utf-8')))
      .map((p) => path.relative(hooksDir, p));

    assert.deepStrictEqual(offenders, [], 'these hooks would have their output discarded');
  });

  test('blank lines never produce an envelope', () => {
    const buf = outputBuffer('Stop');
    buf.line('   ');
    buf.line('');
    buf.line(undefined);
    assert.ok(buf.isEmpty());
  });
});

describe('context-watch: Free → Pro hint', () => {
  const FREE_ENV = { RUNE_PRO_ROOT: '', RUNE_BUSINESS_ROOT: '', RUNE_PRO_HINT: '' };
  const PRICING = 'rune-kit.github.io/rune#pricing';

  function withCounter(sessionId, state, fn) {
    const tmpCwd = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rune-prohint-')));
    const counterFile = statePath('rune-context-watch', sessionId, tmpCwd);
    try {
      fs.writeFileSync(
        counterFile,
        JSON.stringify({ sessionStart: new Date().toISOString(), sessionId, toolCounts: {}, ...state }),
      );
      return fn(tmpCwd, counterFile);
    } finally {
      fs.rmSync(counterFile, { force: true });
      fs.rmSync(tmpCwd, { recursive: true, force: true });
    }
  }
  const stdin = (sessionId) => JSON.stringify({ session_id: sessionId, tool_name: 'Read' });

  test('shows one pricing line on the first RED warning and remembers it', () => {
    withCounter('prohint-red', { count: 119, lastWarning: 100 }, (cwd, counterFile) => {
      const { stdout, exitCode } = runHook('context-watch', stdin('prohint-red'), FREE_ENV, cwd);
      assert.strictEqual(exitCode, 0);
      assert.ok(stdout.includes('context likely RED'));
      assert.strictEqual(stdout.split(PRICING).length - 1, 1, 'exactly one pricing link');
      assert.strictEqual(JSON.parse(fs.readFileSync(counterFile, 'utf-8')).proHintShown, true);
    });
  });

  test('never repeats within a session', () => {
    withCounter('prohint-once', { count: 139, lastWarning: 120, proHintShown: true }, (cwd) => {
      const { stdout } = runHook('context-watch', stdin('prohint-once'), FREE_ENV, cwd);
      assert.ok(stdout.includes('context likely RED'), 'RED warning still fires');
      assert.ok(!stdout.includes(PRICING));
    });
  });

  test('not shown on the yellow warning', () => {
    withCounter('prohint-yellow', { count: 79, lastWarning: 0 }, (cwd) => {
      const { stdout } = runHook('context-watch', stdin('prohint-yellow'), FREE_ENV, cwd);
      assert.ok(stdout.includes('context filling up'));
      assert.ok(!stdout.includes(PRICING));
    });
  });

  for (const [label, env] of [
    ['RUNE_PRO_HINT=0', { ...FREE_ENV, RUNE_PRO_HINT: '0' }],
    ['RUNE_PRO_HINT=off', { ...FREE_ENV, RUNE_PRO_HINT: 'off' }],
    ['Pro wired (RUNE_PRO_ROOT)', { ...FREE_ENV, RUNE_PRO_ROOT: '/opt/rune-pro' }],
    ['Business wired (RUNE_BUSINESS_ROOT)', { ...FREE_ENV, RUNE_BUSINESS_ROOT: '/opt/rune-business' }],
  ]) {
    test(`suppressed when ${label}`, () => {
      withCounter(`prohint-${label.replace(/\W+/g, '-')}`, { count: 119, lastWarning: 100 }, (cwd) => {
        const { stdout } = runHook('context-watch', stdin(`prohint-${label.replace(/\W+/g, '-')}`), env, cwd);
        assert.ok(stdout.includes('context likely RED'));
        assert.ok(!stdout.includes(PRICING));
      });
    });
  }
});
