import assert from 'node:assert';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { describe, test } from 'node:test';
import {
  dispatchHook,
  GATE_LOG_REL,
  gateOutcome,
  mergeGates,
  normalizeEvent,
  translate,
} from '../commands/hook-dispatch.js';

// Plain (non-git) dir so completion-gate stays quiet in the contract tests.
const QUIET_CWD = mkdtempSync(path.join(os.tmpdir(), 'rune-dispatch-'));

function makeIO({ stdinData = '', cwd = QUIET_CWD } = {}) {
  const stdin = new PassThrough();
  stdin.setEncoding = () => {};
  stdin.isTTY = false;
  if (stdinData) {
    stdin.write(stdinData);
  }
  stdin.end();

  const stdout = new PassThrough();
  const stderr = new PassThrough();
  let out = '';
  let err = '';
  stdout.on('data', (chunk) => {
    out += chunk.toString();
  });
  stderr.on('data', (chunk) => {
    err += chunk.toString();
  });
  return { stdin, stdout, stderr, cwd, getOut: () => out, getErr: () => err };
}

describe('dispatchHook', () => {
  test('unknown skill exits 1 in strict mode', async () => {
    const io = makeIO();
    const code = await dispatchHook(['evil-skill'], io);
    assert.strictEqual(code, 1);
    assert.match(io.getErr(), /unknown skill/);
  });

  test('unknown skill exits 0 in gentle mode', async () => {
    const io = makeIO();
    const code = await dispatchHook(['evil-skill', '--gentle'], io);
    assert.strictEqual(code, 0);
    assert.match(io.getErr(), /unknown skill/);
  });

  test('missing skill name errors', async () => {
    const io = makeIO();
    const code = await dispatchHook([], io);
    assert.strictEqual(code, 1);
    assert.match(io.getErr(), /missing skill/);
  });

  test('known skill succeeds and emits advisory line', async () => {
    const io = makeIO({ stdinData: JSON.stringify({ tool_name: 'Edit' }) });
    const code = await dispatchHook(['preflight', '--gentle'], io);
    assert.strictEqual(code, 0);
    assert.match(io.getErr(), /rune-hook: preflight/);
    assert.match(io.getErr(), /advisory/);
    assert.match(io.getErr(), /Edit/);
    assert.strictEqual(io.getOut(), '', 'claude format keeps stdout empty (Cursor imports Claude hooks)');
  });

  test('strict mode prints enforcing label (nothing to check → pass)', async () => {
    const io = makeIO({ stdinData: '{}' });
    const code = await dispatchHook(['sentinel'], io);
    assert.strictEqual(code, 0);
    assert.match(io.getErr(), /enforcing/);
  });

  test('loop guard blocks the 5th identical call in strict and only warns in gentle', async () => {
    const cwd = mkdtempSync(path.join(os.tmpdir(), 'rune-loop-dispatch-'));
    mkdirSync(path.join(cwd, '.rune'), { recursive: true });
    const payload = JSON.stringify({
      hook_event_name: 'PreToolUse',
      session_id: 's1',
      tool_name: 'Edit',
      tool_input: { file_path: 'src/a.js' },
    });
    for (let i = 0; i < 4; i++) {
      const io = makeIO({ stdinData: payload, cwd });
      assert.strictEqual(await dispatchHook(['preflight'], io), 0, `call ${i + 1} must not block`);
    }
    const fifth = makeIO({ stdinData: payload, cwd });
    assert.strictEqual(await dispatchHook(['preflight'], fifth), 2);
    assert.match(fifth.getErr(), /loop-guard/);

    const gentle = makeIO({ stdinData: payload, cwd });
    assert.strictEqual(await dispatchHook(['preflight', '--gentle'], gentle), 0);
    assert.match(gentle.getErr(), /loop-guard/);
    assert.match(gentle.getErr(), /advisory/);
  });

  test('sentinel guards repeated shell calls', async () => {
    const cwd = mkdtempSync(path.join(os.tmpdir(), 'rune-loop-shell-'));
    mkdirSync(path.join(cwd, '.rune'), { recursive: true });
    const payload = JSON.stringify({
      hook_event_name: 'PreToolUse',
      session_id: 's4',
      tool_name: 'Bash',
      tool_input: { command: 'npm test' },
    });
    for (let i = 0; i < 4; i++) {
      assert.strictEqual(await dispatchHook(['sentinel'], makeIO({ stdinData: payload, cwd })), 0);
    }
    assert.strictEqual(await dispatchHook(['sentinel'], makeIO({ stdinData: payload, cwd })), 2);
  });

  test('loop guard counts one call once when preflight and sentinel both run', async () => {
    const cwd = mkdtempSync(path.join(os.tmpdir(), 'rune-loop-once-'));
    mkdirSync(path.join(cwd, '.rune'), { recursive: true });
    const payload = JSON.stringify({
      hook_event_name: 'PreToolUse',
      session_id: 's3',
      tool_name: 'Bash',
      tool_input: { command: 'npm test' },
    });
    await dispatchHook(['preflight'], makeIO({ stdinData: payload, cwd }));
    await dispatchHook(['sentinel'], makeIO({ stdinData: payload, cwd }));
    const state = JSON.parse(readFileSync(path.join(cwd, '.rune', 'cache', 'loop-guard', 'sess-s3.json'), 'utf8'));
    assert.deepStrictEqual(
      Object.values(state.entries).map((e) => e.count),
      [1],
    );
  });

  test('loop guard ignores read-only tools', async () => {
    const cwd = mkdtempSync(path.join(os.tmpdir(), 'rune-loop-read-'));
    mkdirSync(path.join(cwd, '.rune'), { recursive: true });
    const payload = JSON.stringify({
      hook_event_name: 'PreToolUse',
      session_id: 's2',
      tool_name: 'Read',
      tool_input: { file_path: 'a.md' },
    });
    for (let i = 0; i < 6; i++) {
      const io = makeIO({ stdinData: payload, cwd });
      assert.strictEqual(await dispatchHook(['preflight'], io), 0);
      assert.doesNotMatch(io.getErr(), /loop-guard/);
    }
  });

  test('secret hygiene flags a secret written under .rune and stays quiet elsewhere', async () => {
    const cwd = mkdtempSync(path.join(os.tmpdir(), 'rune-secret-hook-'));
    mkdirSync(path.join(cwd, '.rune'), { recursive: true });
    const inside = path.join(cwd, '.rune', 'memory.md');
    writeFileSync(inside, `token: ghp_${'a'.repeat(36)}\n`);
    const io = makeIO({
      stdinData: JSON.stringify({
        hook_event_name: 'PostToolUse',
        tool_name: 'Write',
        tool_input: { file_path: inside },
      }),
      cwd,
    });
    assert.strictEqual(await dispatchHook(['dependency-doctor'], io), 0);
    assert.match(io.getOut(), /secret-hygiene/);
    assert.match(io.getOut(), /github-token at line 1/);
    assert.doesNotMatch(io.getOut(), /ghp_/);
    assert.strictEqual(JSON.parse(io.getOut()).hookSpecificOutput.hookEventName, 'PostToolUse');

    const outside = path.join(cwd, 'docs', 'note.md');
    mkdirSync(path.dirname(outside), { recursive: true });
    writeFileSync(outside, `token: ghp_${'a'.repeat(36)}\n`);
    const quiet = makeIO({
      stdinData: JSON.stringify({
        hook_event_name: 'PostToolUse',
        tool_name: 'Write',
        tool_input: { file_path: outside },
      }),
      cwd,
    });
    await dispatchHook(['dependency-doctor'], quiet);
    assert.doesNotMatch(quiet.getOut(), /secret-hygiene/);
  });

  test('mergeGates keeps the lead envelope event name', () => {
    const merged = mergeGates(
      {
        status: 0,
        stdout: `${JSON.stringify({ systemMessage: 'a', hookSpecificOutput: { hookEventName: 'PostToolUse' } })}\n`,
        stderr: '',
      },
      { status: 0, stdout: `${JSON.stringify({ systemMessage: 'b' })}\n`, stderr: '' },
    );
    assert.strictEqual(JSON.parse(merged.stdout).hookSpecificOutput.hookEventName, 'PostToolUse');
  });

  // Cursor: invalid JSON from a permission hook blocks the action (cursor.com/docs/hooks)
  for (const event of ['preToolUse', 'beforeShellExecution', 'beforeMCPExecution', 'beforeReadFile', 'subagentStart']) {
    test(`--format cursor: ${event} prints {"permission":"allow"}`, async () => {
      const io = makeIO({ stdinData: JSON.stringify({ hook_event_name: event, tool_name: 'Write' }) });
      const code = await dispatchHook(['preflight', '--gentle', '--format', 'cursor'], io);
      assert.strictEqual(code, 0);
      assert.deepStrictEqual(JSON.parse(io.getOut()), { permission: 'allow' });
    });
  }

  for (const event of ['afterFileEdit', 'postToolUse', 'stop']) {
    test(`--format=cursor: ${event} prints {} (no follow-up, no override)`, async () => {
      const io = makeIO({ stdinData: JSON.stringify({ hook_event_name: event }) });
      await dispatchHook(['completion-gate', '--gentle', '--format=cursor'], io);
      assert.deepStrictEqual(JSON.parse(io.getOut()), {});
    });
  }

  // A permission hook blocks on `{}`, so an event the dispatcher can't identify
  // (no hook_event_name, cut-off or non-JSON stdin) must get the allow form.
  for (const [label, stdinData] of [
    ['missing hook_event_name', JSON.stringify({ tool_name: 'Shell' })],
    ['non-JSON stdin', '{"hook_event_name": "beforeShellExec'],
    ['empty stdin', ''],
  ]) {
    test(`--format cursor: ${label} falls back to {"permission":"allow"}`, async () => {
      const io = makeIO({ stdinData });
      const code = await dispatchHook(['sentinel', '--gentle', '--format', 'cursor'], io);
      assert.strictEqual(code, 0);
      assert.deepStrictEqual(JSON.parse(io.getOut()), { permission: 'allow' });
    });
  }

  test('--format gemini: stdout is exactly one JSON object', async () => {
    const io = makeIO({ stdinData: JSON.stringify({ hook_event_name: 'BeforeTool', tool_name: 'write_file' }) });
    const code = await dispatchHook(['preflight', '--format', 'gemini', '--gentle'], io);
    assert.strictEqual(code, 0);
    assert.deepStrictEqual(JSON.parse(io.getOut()), {});
    assert.match(io.getErr(), /write_file/);
  });

  test('--format value is not mistaken for the skill name', async () => {
    const io = makeIO({ stdinData: '{}' });
    const code = await dispatchHook(['--format', 'gemini', 'sentinel'], io);
    assert.strictEqual(code, 0);
    assert.match(io.getErr(), /sentinel/);
  });

  test('malformed stdin does not crash', async () => {
    const io = makeIO({ stdinData: 'not json at all' });
    const code = await dispatchHook(['completion-gate', '--gentle'], io);
    assert.strictEqual(code, 0);
  });

  // T5: invalid skill name (not in allowlist) → exits non-zero, stderr contains rejected name
  test('T5: skill not in allowlist exits 1 in strict mode with name in stderr', async () => {
    const io = makeIO();
    const code = await dispatchHook(['totally-fake-skill'], io);
    assert.strictEqual(code, 1);
    assert.ok(io.getErr().includes('totally-fake-skill'), 'stderr must contain the rejected skill name');
  });

  // T6: stdin larger than 1MB → truncates or errors gracefully (no OOM)
  test('T6: stdin larger than 1MB is rejected gracefully', async () => {
    // Build a payload just over the 1MB limit
    const big = 'x'.repeat(1_100_000);
    const io = makeIO({ stdinData: big });
    // Should not throw — must return an exit code (0 or 1, gentle or strict)
    const code = await dispatchHook(['preflight', '--gentle'], io);
    assert.ok(typeof code === 'number', 'must return a numeric exit code');
    // gentle mode: still exits 0 even if stdin was discarded
    assert.strictEqual(code, 0);
  });

  // ── Real gates (v2.33.0: dispatcher runs hooks/*.cjs, strict actually blocks) ──
  const keyEvent = (extra = {}) =>
    JSON.stringify({ tool_name: 'Read', tool_input: { file_path: 'secrets/id_rsa' }, ...extra });

  test('preflight strict: private key read is BLOCKED with exit 2 + reason on stderr', async () => {
    const io = makeIO({ stdinData: keyEvent({ hook_event_name: 'PreToolUse' }) });
    const code = await dispatchHook(['preflight'], io);
    assert.strictEqual(code, 2);
    assert.match(io.getErr(), /privacy-mesh\] BLOCKED: secrets\/id_rsa/);
    assert.match(io.getErr(), /BLOCK/);
    assert.match(JSON.parse(io.getOut()).systemMessage, /BLOCKED/);
  });

  test('preflight gentle: same read passes (exit 0) with an advisory', async () => {
    const io = makeIO({ stdinData: keyEvent() });
    const code = await dispatchHook(['preflight', '--gentle'], io);
    assert.strictEqual(code, 0);
    assert.match(io.getErr(), /would block/);
    assert.strictEqual(io.getOut(), '');
  });

  test('preflight strict --format cursor: deny JSON + exit 2', async () => {
    const io = makeIO({ stdinData: keyEvent({ hook_event_name: 'preToolUse' }) });
    const code = await dispatchHook(['preflight', '--format', 'cursor'], io);
    assert.strictEqual(code, 2);
    const out = JSON.parse(io.getOut());
    assert.strictEqual(out.permission, 'deny');
    assert.match(out.agent_message, /BLOCKED/);
  });

  test('preflight strict --format cursor: Cursor top-level `path` payload is normalized', async () => {
    const io = makeIO({
      stdinData: JSON.stringify({ hook_event_name: 'beforeReadFile', file_path: 'certs/server.pem' }),
    });
    const code = await dispatchHook(['preflight', '--format', 'cursor'], io);
    assert.strictEqual(code, 2);
    assert.strictEqual(JSON.parse(io.getOut()).permission, 'deny');
  });

  test('preflight strict --format gemini: decision deny + exit 2', async () => {
    const io = makeIO({ stdinData: keyEvent({ hook_event_name: 'BeforeTool' }) });
    const code = await dispatchHook(['preflight', '--format', 'gemini'], io);
    assert.strictEqual(code, 2);
    assert.deepStrictEqual(Object.keys(JSON.parse(io.getOut())).sort(), ['decision', 'reason']);
  });

  test('preflight strict: ordinary file passes', async () => {
    const io = makeIO({ stdinData: JSON.stringify({ tool_name: 'Write', tool_input: { file_path: 'src/app.ts' } }) });
    assert.strictEqual(await dispatchHook(['preflight'], io), 0);
  });

  // ── Verdict log (.rune/metrics/gate-outcomes.jsonl → Business Govern tab) ──
  const readLog = (dir) =>
    readFileSync(path.join(dir, GATE_LOG_REL), 'utf-8')
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l))
      .filter((r) => r.source === 'hook-dispatch');

  test('verdict log: blocked, bypassed and passed land in gate-outcomes.jsonl', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'rune-verdicts-'));
    mkdirSync(path.join(dir, '.rune'));
    await dispatchHook(['preflight'], makeIO({ stdinData: keyEvent({ hook_event_name: 'PreToolUse' }), cwd: dir }));
    await dispatchHook(['preflight', '--gentle'], makeIO({ stdinData: keyEvent(), cwd: dir }));
    await dispatchHook(
      ['preflight'],
      makeIO({ stdinData: JSON.stringify({ tool_name: 'Write', tool_input: { file_path: 'src/a.ts' } }), cwd: dir }),
    );
    const log = readLog(dir);
    assert.deepStrictEqual(
      log.map((r) => r.outcome),
      ['blocked', 'bypassed', 'passed'],
    );
    assert.ok(log.every((r) => r.gate === 'preflight' && typeof r.ts === 'string'));
    assert.strictEqual(log[0].mode, 'enforcing');
    assert.strictEqual(log[1].mode, 'advisory');
    assert.strictEqual(log[0].tool, 'Read');
  });

  test('verdict log: passes are not written outside a Rune project', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'rune-verdicts-bare-'));
    await dispatchHook(
      ['preflight'],
      makeIO({ stdinData: JSON.stringify({ tool_name: 'Write', tool_input: { file_path: 'src/a.ts' } }), cwd: dir }),
    );
    assert.ok(!existsSync(path.join(dir, '.rune')), 'a pass must not create .rune/ in an unrelated repo');
  });

  test('verdict log: RUNE_GATE_LOG=0 disables logging', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'rune-verdicts-off-'));
    mkdirSync(path.join(dir, '.rune'));
    process.env.RUNE_GATE_LOG = '0';
    try {
      await dispatchHook(['preflight', '--gentle'], makeIO({ stdinData: keyEvent(), cwd: dir }));
    } finally {
      delete process.env.RUNE_GATE_LOG;
    }
    assert.ok(!existsSync(path.join(dir, GATE_LOG_REL)), 'no gate writes the log when disabled');
  });

  test('gateOutcome classifies crashed gates as error', () => {
    assert.strictEqual(gateOutcome('preflight', { status: null }, {}, false), 'error');
    assert.strictEqual(gateOutcome('dependency-doctor', { status: 2 }, {}, true), 'passed');
  });

  test('sentinel strict: git commit with a staged secret is BLOCKED', async () => {
    const repo = mkdtempSync(path.join(os.tmpdir(), 'rune-sentinel-'));
    const git = (...args) => execFileSync('git', args, { cwd: repo, stdio: 'pipe' });
    git('init', '-q');
    // Built at runtime so this test file does not itself contain a secret pattern.
    writeFileSync(path.join(repo, 'config.js'), `const k = "${'AKIA'}${'ABCDEFGHIJKLMNOP'}";\n`);
    git('add', 'config.js');
    const io = makeIO({
      stdinData: JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'git commit -m x' } }),
      cwd: repo,
    });
    const code = await dispatchHook(['sentinel'], io);
    assert.strictEqual(code, 2);
    assert.match(io.getErr(), /AWS Access Key/);
  });

  test('sentinel: Cursor beforeShellExecution top-level command is normalized', () => {
    const e = normalizeEvent({ hook_event_name: 'beforeShellExecution', command: 'git commit -m x' });
    assert.strictEqual(e.tool_name, 'Bash');
    assert.strictEqual(e.tool_input.command, 'git commit -m x');
  });

  test('dependency-doctor: manifest edit → advisory, never blocks', async () => {
    const io = makeIO({ stdinData: JSON.stringify({ tool_name: 'Edit', tool_input: { file_path: 'package.json' } }) });
    const code = await dispatchHook(['dependency-doctor'], io);
    assert.strictEqual(code, 0);
    assert.match(JSON.parse(io.getOut()).systemMessage, /dependency-doctor\] package\.json changed/);
  });

  test('completion-gate: uncommitted changes → advisory on Stop, never blocks', async () => {
    const repo = mkdtempSync(path.join(os.tmpdir(), 'rune-gate-'));
    execFileSync('git', ['init', '-q'], { cwd: repo });
    mkdirSync(path.join(repo, 'src'));
    writeFileSync(path.join(repo, 'src', 'a.js'), 'x\n');
    const io = makeIO({ stdinData: JSON.stringify({ hook_event_name: 'Stop' }), cwd: repo });
    const code = await dispatchHook(['completion-gate'], io);
    assert.strictEqual(code, 0);
    assert.match(JSON.parse(io.getOut()).systemMessage, /uncommitted change/);
  });

  test('completion-gate: stop_hook_active short-circuits', async () => {
    const io = makeIO({ stdinData: JSON.stringify({ hook_event_name: 'Stop', stop_hook_active: true }) });
    assert.strictEqual(await dispatchHook(['completion-gate'], io), 0);
    assert.strictEqual(io.getOut(), '');
  });

  test('crashed gate fails open', () => {
    const r = translate({
      skill: 'preflight',
      format: 'cursor',
      gentle: false,
      eventName: 'preToolUse',
      gate: { status: 1, stdout: '', stderr: 'boom' },
    });
    assert.strictEqual(r.code, 0);
    assert.deepStrictEqual(JSON.parse(r.stdout), { permission: 'allow' });
  });

  test('advisory skills never block even on exit 2', () => {
    const r = translate({
      skill: 'quarantine',
      format: 'claude',
      gentle: false,
      eventName: 'PostToolUse',
      gate: { status: 2, stdout: '', stderr: 'x' },
    });
    assert.strictEqual(r.code, 0);
  });

  test('opencode format translates blocks to exit 2 and advisories to exit 0', () => {
    const blocked = translate({
      skill: 'preflight',
      format: 'opencode',
      gentle: false,
      eventName: 'PreToolUse',
      gate: { status: 2, stdout: '', stderr: 'secret found' },
    });
    assert.strictEqual(blocked.code, 2);
    assert.match(blocked.stderr, /secret found/);

    const gentle = translate({
      skill: 'preflight',
      format: 'opencode',
      gentle: true,
      eventName: 'PreToolUse',
      gate: { status: 2, stdout: '', stderr: 'secret found' },
    });
    assert.strictEqual(gentle.code, 0);
    assert.match(gentle.stderr, /would block/);
  });
});

// --- completion-gate runs the project's checks (compiler/lib/verify-checks.js) ---

describe('completion-gate: project checks at Stop', () => {
  const PASS = "import { test } from 'node:test';\ntest('ok', () => {});\n";
  const FAIL =
    "import { test } from 'node:test';\nimport assert from 'node:assert';\ntest('bad', () => assert.strictEqual(1, 2));\n";

  function repo(testBody) {
    process.env.RUNE_CHECKS_STATE_DIR = mkdtempSync(path.join(os.tmpdir(), 'rune-gate-state-'));
    const root = mkdtempSync(path.join(os.tmpdir(), 'rune-gate-checks-'));
    execFileSync('git', ['init', '-q'], { cwd: root });
    mkdirSync(path.join(root, '.rune'));
    writeFileSync(path.join(root, 'a.test.mjs'), testBody);
    writeFileSync(
      path.join(root, '.rune', 'checks.json'),
      JSON.stringify({ checks: [{ name: 'test', kind: 'test', run: [process.execPath, '--test', 'a.test.mjs'] }] }),
    );
    return root;
  }

  const stop = (extra = {}) => JSON.stringify({ hook_event_name: 'Stop', ...extra });

  test('green checks → exit 0 with the evidence line', async () => {
    const io = makeIO({ stdinData: stop(), cwd: repo(PASS) });
    assert.strictEqual(await dispatchHook(['completion-gate'], io), 0);
    assert.match(JSON.parse(io.getOut()).systemMessage, /checks green on this tree \(1 ran\)[\s\S]*✓ test/);
  });

  test('strict + red → blocks the stop once (exit 2, failing output on stderr)', async () => {
    const cwd = repo(FAIL);
    const io = makeIO({ stdinData: stop(), cwd });
    assert.strictEqual(await dispatchHook(['completion-gate'], io), 2);
    assert.match(io.getErr(), /checks are RED/);
    // Node 18/20 print TAP ("expected: 2"), Node 22+ the spec reporter ("1 !== 2").
    assert.match(io.getErr(), /1 !== 2|expected: 2/);
    const log = readFileSync(path.join(cwd, GATE_LOG_REL), 'utf-8').trim().split('\n').map(JSON.parse);
    assert.strictEqual(log.at(-1).outcome, 'blocked');
    assert.deepStrictEqual(log.at(-1).checks, [{ name: 'test', status: 'fail', count: 1 }]);
  });

  test('loop guard: the same red tree is not blocked twice', async () => {
    const cwd = repo(FAIL);
    assert.strictEqual(await dispatchHook(['completion-gate'], makeIO({ stdinData: stop(), cwd })), 2);
    const again = makeIO({ stdinData: stop(), cwd });
    assert.strictEqual(await dispatchHook(['completion-gate'], again), 0);
    assert.match(JSON.parse(again.getOut()).systemMessage, /not blocking again for this tree \(loop guard\)/);
  });

  test('loop guard: stop_hook_active never blocks, still reports red', async () => {
    const io = makeIO({ stdinData: stop({ stop_hook_active: true }), cwd: repo(FAIL) });
    assert.strictEqual(await dispatchHook(['completion-gate'], io), 0);
    assert.match(JSON.parse(io.getOut()).systemMessage, /still RED/);
  });

  test('a changed tree after a block can be blocked again', async () => {
    const cwd = repo(FAIL);
    assert.strictEqual(await dispatchHook(['completion-gate'], makeIO({ stdinData: stop(), cwd })), 2);
    writeFileSync(path.join(cwd, 'a.test.mjs'), `${FAIL}// still wrong\n`);
    assert.strictEqual(await dispatchHook(['completion-gate'], makeIO({ stdinData: stop(), cwd })), 2);
  });

  test('gentle + red → never blocks, shows the red results, logs "bypassed"', async () => {
    const cwd = repo(FAIL);
    const io = makeIO({ stdinData: stop(), cwd });
    assert.strictEqual(await dispatchHook(['completion-gate', '--gentle'], io), 0);
    assert.match(io.getErr(), /would block \(strict preset\)/);
    assert.match(JSON.parse(io.getOut()).systemMessage, /checks are RED/);
    const log = readFileSync(path.join(cwd, GATE_LOG_REL), 'utf-8').trim().split('\n').map(JSON.parse);
    assert.strictEqual(log.at(-1).outcome, 'bypassed');
  });

  test('gentle does not arm the loop guard (strict still blocks that tree later)', async () => {
    const cwd = repo(FAIL);
    await dispatchHook(['completion-gate', '--gentle'], makeIO({ stdinData: stop(), cwd }));
    assert.strictEqual(await dispatchHook(['completion-gate'], makeIO({ stdinData: stop(), cwd })), 2);
  });

  test('RUNE_CHECKS=0 restores the reminder-only advisory', async () => {
    process.env.RUNE_CHECKS = '0';
    try {
      const io = makeIO({ stdinData: stop(), cwd: repo(FAIL) });
      assert.strictEqual(await dispatchHook(['completion-gate'], io), 0);
      assert.match(JSON.parse(io.getOut()).systemMessage, /uncommitted change/);
    } finally {
      delete process.env.RUNE_CHECKS;
    }
  });

  test('cursor stop: a block continues the agent with followup_message (exit 0)', async () => {
    const io = makeIO({ stdinData: JSON.stringify({ hook_event_name: 'stop' }), cwd: repo(FAIL) });
    assert.strictEqual(await dispatchHook(['completion-gate', '--format', 'cursor'], io), 0);
    assert.match(JSON.parse(io.getOut()).followup_message, /checks are RED/);
  });

  test('antigravity Stop stays advisory ({"decision":"allow"})', async () => {
    const io = makeIO({ stdinData: '{}', cwd: repo(FAIL) });
    assert.strictEqual(await dispatchHook(['completion-gate', '--format', 'antigravity', '--event', 'Stop'], io), 0);
    assert.deepStrictEqual(JSON.parse(io.getOut()), { decision: 'allow' });
    assert.match(io.getErr(), /checks are RED/);
  });
});
