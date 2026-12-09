import assert from 'node:assert';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { claude, codex, GROK_IMPORT_FLAGS, getAgent, grok } from '../lib/bench-agents.mjs';
import { listTasks, MEMORY_DIR, parseTapSummary, selfTestTask, sessionPrompts } from '../lib/bench-grade.mjs';
import { addedLines, compareSessions, parseAuditLog, pitfallsHit } from '../lib/bench-memory.mjs';
import { MCP_SERVER_NAME, NM_PROMPT, nmRunEnv, resolveNm } from '../lib/bench-nm.mjs';
import {
  aggregate,
  aggregateMemory,
  delta,
  memoryIsSmoke,
  projectFullRun,
  README_END,
  README_START,
  readmeEligibility,
  renderMemoryTable,
  renderReadmeBlock,
  renderTable,
  summarize,
  updateReadme,
} from '../lib/bench-report.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

describe('bench grader self-test (no model)', () => {
  const tasks = listTasks();
  test('there are 10 tasks with prompts', () => {
    assert.strictEqual(tasks.length, 10);
    for (const t of tasks) assert.ok(t.prompt.length > 80, `${t.id} prompt too short`);
  });
  for (const t of tasks) {
    test(`${t.id}: fixture fails the hidden tests, reference solution passes`, () => {
      const r = selfTestTask(t);
      assert.ok(r.ok, r.problems.join('\n'));
    });
  }
  test('task filter: numeric ids match the number, not a prefix', () => {
    assert.deepStrictEqual(
      listTasks({ filter: '01,10' }).map((t) => t.id),
      ['01-validation', '10-auth-system'],
    );
    assert.deepStrictEqual(
      listTasks({ filter: '1' }).map((t) => t.id),
      ['01-validation'],
    );
    assert.deepStrictEqual(
      listTasks({ filter: 'cursor' }).map((t) => t.id),
      ['03-cursor-pagination'],
    );
  });
  test('parseTapSummary', () => {
    assert.deepStrictEqual(parseTapSummary('ok 1\n# tests 6\n# suites 0\n# pass 5\n# fail 1\n'), {
      total: 6,
      passed: 5,
      failed: 1,
    });
    assert.deepStrictEqual(parseTapSummary('garbage'), { total: null, passed: null, failed: null });
  });
});

describe('bench agent adapters', () => {
  test('grok command uses the verified headless flags and closes nothing interactive', () => {
    const args = grok.command({ promptFile: '/p.md', cwd: '/w', model: 'm', maxTurns: 40 });
    assert.deepStrictEqual(args, [
      '--prompt-file',
      '/p.md',
      '--output-format',
      'json',
      '--always-approve',
      '--no-memory',
      '--max-turns',
      '40',
      '--cwd',
      '/w',
      '-m',
      'm',
    ]);
    assert.strictEqual(grok.command({ promptFile: 'p', cwd: 'w', maxTurns: 1 }).at(-1), grok.defaultModel);
  });

  test('grok isolation: temp home, shared auth path, imports off', () => {
    const env = grok.isolatedEnv('/iso', { PATH: '/bin', RUNE_BENCH_GROK_AUTH: '/real/auth.json' });
    assert.strictEqual(env.GROK_HOME, '/iso');
    assert.strictEqual(env.HOME, '/iso');
    assert.strictEqual(env.USERPROFILE, '/iso');
    assert.strictEqual(env.GROK_AUTH_PATH, '/real/auth.json');
    assert.strictEqual(env.PATH, '/bin');
    assert.strictEqual(GROK_IMPORT_FLAGS.length, 15);
    for (const k of GROK_IMPORT_FLAGS) assert.strictEqual(env[k], '0');
  });

  test('grok installs Rune as a trusted local plugin', () => {
    assert.deepStrictEqual(grok.installRune('/rune'), [{ args: ['plugin', 'install', '/rune', '--trust'] }]);
  });

  test('grok parse reads usage, cost, turns', () => {
    const out = JSON.stringify({
      text: 'done',
      stopReason: 'end_turn',
      usage: { total_tokens: 66800, input_tokens: 65000, output_tokens: 1800 },
      num_turns: 4,
      total_cost_usd: 0.117,
    });
    assert.deepStrictEqual(grok.parse(`progress line\n${out}`), {
      tokens: 66800,
      inputTokens: 65000,
      outputTokens: 1800,
      costUsd: 0.117,
      turns: 4,
      stopReason: 'end_turn',
      text: 'done',
    });
    assert.strictEqual(grok.parse('not json'), null);
  });

  test('claude: --plugin-dir only in the with arm; parse sums cache tokens', () => {
    assert.ok(!claude.command({ prompt: 'x', maxTurns: 5 }).includes('--plugin-dir'));
    const w = claude.command({ prompt: 'x', maxTurns: 5, withRune: true, runeDir: '/r' });
    assert.deepStrictEqual(w.slice(w.indexOf('--plugin-dir'), w.indexOf('--plugin-dir') + 2), ['--plugin-dir', '/r']);
    const p = claude.parse(
      JSON.stringify({
        result: 'ok',
        subtype: 'success',
        num_turns: 3,
        total_cost_usd: 0.5,
        usage: { input_tokens: 10, output_tokens: 20, cache_read_input_tokens: 30, cache_creation_input_tokens: 40 },
      }),
    );
    assert.strictEqual(p.tokens, 100);
    assert.strictEqual(p.costUsd, 0.5);
  });

  test('codex: JSONL usage is summed over turns; Rune set up in the work dir', () => {
    const lines = [
      { type: 'turn.completed', usage: { input_tokens: 100, output_tokens: 10 } },
      { type: 'item.completed', item: { type: 'agent_message', text: 'fixed' } },
      { type: 'turn.completed', usage: { input_tokens: 50, output_tokens: 5 } },
    ]
      .map((e) => JSON.stringify(e))
      .join('\n');
    const p = codex.parse(lines);
    assert.strictEqual(p.tokens, 165);
    assert.strictEqual(p.turns, 2);
    assert.strictEqual(p.text, 'fixed');
    assert.ok(codex.installRuneInWorkdir('/r')[0].args.includes('codex'));
  });

  test('unknown agent throws', () => {
    assert.throws(() => getAgent('nope'), /unknown agent/);
  });
});

function fakeResults({ runs = 3, tasks = ['01-a', '02-b'], parsed = true } = {}) {
  const results = [];
  for (const task of tasks) {
    for (let rep = 1; rep <= runs; rep++) {
      results.push({
        task,
        difficulty: 'Easy',
        arm: 'without',
        rep,
        parsed,
        correct: rep !== 1,
        tokens: 1000,
        costUsd: 0.2,
        wallMs: 10000,
        hiddenPassed: 3,
        hiddenTotal: 4,
      });
      results.push({
        task,
        difficulty: 'Easy',
        arm: 'with',
        rep,
        parsed,
        correct: true,
        tokens: 800,
        costUsd: 0.25,
        wallMs: 9000,
        hiddenPassed: 4,
        hiddenTotal: 4,
      });
    }
  }
  return {
    meta: {
      agent: 'grok',
      agentVersion: '1.0.104',
      model: 'm',
      runs,
      tasks,
      rune: { version: '2.36.0', commit: 'abcdef123' },
      startedAt: '2026-12-09T00:00:00Z',
    },
    results,
  };
}

describe('bench report', () => {
  test('aggregate + summarize compute per-task means and deltas', () => {
    const agg = aggregate(fakeResults().results);
    assert.strictEqual(agg.length, 2);
    assert.strictEqual(agg[0].arms.without.correct, 2);
    assert.strictEqual(agg[0].arms.with.tokens, 800);
    const s = summarize(agg);
    assert.ok(Math.abs(s.tokens - -0.2) < 1e-9);
    assert.ok(Math.abs(s.costUsd - 0.25) < 1e-9);
    assert.strictEqual(s.correctWith, 6);
    assert.strictEqual(delta(0, 5), null);
  });

  test('table shows deltas and correct counts', () => {
    const md = renderTable(fakeResults());
    assert.match(md, /\| 1 \| a \| Easy \| −20% \| \+25% \| −10% \| 2\/3 → 3\/3 \|/);
    assert.match(md, /Average/);
    assert.match(md, /hidden tests/);
  });

  test('README eligibility: full runs only', () => {
    assert.strictEqual(readmeEligibility(fakeResults()).ok, true);
    const smoke = readmeEligibility(fakeResults({ runs: 1 }));
    assert.strictEqual(smoke.ok, false);
    assert.match(smoke.reasons.join('\n'), /1\/3 completed runs/);
    assert.strictEqual(readmeEligibility(fakeResults({ parsed: false })).ok, false, 'failed agent runs do not count');
    const missing = fakeResults();
    missing.meta.tasks.push('03-c');
    assert.strictEqual(readmeEligibility(missing).ok, false);
  });

  test('updateReadme replaces only the marked block', () => {
    const readme = `intro\n${README_START}\nold\n${README_END}\noutro\n`;
    const out = updateReadme(readme, 'NEW');
    assert.strictEqual(out, `intro\n${README_START}\nNEW\n${README_END}\noutro\n`);
    assert.throws(() => updateReadme('no markers', 'x'), /no <!-- bench:start -->/);
  });

  test('the real README carries the bench markers', () => {
    const readme = readFileSync(path.join(ROOT, 'README.md'), 'utf8');
    assert.ok(readme.includes(README_START) && readme.includes(README_END));
    assert.match(renderReadmeBlock(fakeResults()), /<details>[\s\S]*Average/);
  });

  test('bench-report --readme refuses a smoke run (exit 2) and leaves README alone', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'rune-bench-report-'));
    try {
      const file = path.join(dir, 'smoke.json');
      writeFileSync(file, JSON.stringify(fakeResults({ runs: 1 })));
      const before = readFileSync(path.join(ROOT, 'README.md'), 'utf8');
      const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'bench-report.mjs'), file, '--readme'], {
        encoding: 'utf8',
      });
      assert.strictEqual(r.status, 2, r.stderr);
      assert.match(r.stderr, /not a full run/);
      assert.strictEqual(readFileSync(path.join(ROOT, 'README.md'), 'utf8'), before);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('bench runner end to end with a fake agent', { skip: process.platform === 'win32' }, () => {
  test('with/without arms run, Rune is installed only in the with arm, hidden tests grade', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'rune-bench-e2e-'));
    try {
      const log = path.join(dir, 'calls.log');
      const fake = path.join(dir, 'fake-grok.mjs');
      const solution = path.join(ROOT, 'bench', 'tasks', '02-n-plus-one', 'solution');
      writeFileSync(
        fake,
        `#!${process.execPath}
import { appendFileSync, cpSync } from 'node:fs';
const a = process.argv.slice(2);
appendFileSync(${JSON.stringify(log)}, JSON.stringify({ a, home: process.env.GROK_HOME, auth: process.env.GROK_AUTH_PATH }) + '\\n');
if (a[0] === '--version') { console.log('grok 0.0.0-fake'); process.exit(0); }
if (a[0] === 'plugin') process.exit(0);
const cwd = a[a.indexOf('--cwd') + 1];
if (a.includes('--prompt-file')) cpSync(${JSON.stringify(solution)}, cwd, { recursive: true });
console.log(JSON.stringify({ text: 'ok', usage: { total_tokens: 1234 }, num_turns: 2, total_cost_usd: 0.01 }));
`,
      );
      chmodSync(fake, 0o755);
      const out = path.join(dir, 'res.json');
      const r = spawnSync(
        process.execPath,
        [path.join(ROOT, 'scripts', 'bench.mjs'), '--tasks', '02', '--runs', '1', '--out', out],
        {
          encoding: 'utf8',
          env: { ...process.env, RUNE_BENCH_GROK_BIN: fake, RUNE_BENCH_GROK_AUTH: '/nonexistent/auth.json' },
          timeout: 120000,
        },
      );
      assert.strictEqual(r.status, 0, r.stderr + r.stdout);
      const data = JSON.parse(readFileSync(out, 'utf8'));
      assert.strictEqual(data.results.length, 2);
      for (const rec of data.results) {
        assert.strictEqual(rec.correct, true, JSON.stringify(rec));
        assert.strictEqual(rec.tokens, 1234);
        assert.strictEqual(rec.hiddenPassed, rec.hiddenTotal);
      }
      assert.strictEqual(data.meta.agentVersion, 'grok 0.0.0-fake');
      const calls = readFileSync(log, 'utf8').trim().split('\n').map(JSON.parse);
      const installs = calls.filter((c) => c.a[0] === 'plugin');
      assert.strictEqual(installs.length, 1, 'Rune installed once (with arm only)');
      assert.deepStrictEqual(installs[0].a.slice(0, 2), ['plugin', 'install']);
      const runsCalls = calls.filter((c) => c.a.includes('--prompt-file'));
      assert.strictEqual(runsCalls.length, 2);
      assert.notStrictEqual(runsCalls[0].home, runsCalls[1].home, 'each run gets its own isolated home');
      for (const c of runsCalls) assert.strictEqual(c.auth, '/nonexistent/auth.json');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('--dry-run prints the interleaved plan', () => {
    const r = spawnSync(
      process.execPath,
      [path.join(ROOT, 'scripts', 'bench.mjs'), '--dry-run', '--tasks', '01', '--runs', '2'],
      { encoding: 'utf8' },
    );
    assert.strictEqual(r.status, 0);
    assert.match(r.stdout, /4 runs/);
    assert.match(
      r.stdout,
      /01-validation · without · #1\n {2}01-validation · with · #1\n {2}01-validation · with · #2/,
    );
  });
});

describe('bench memory suite (multi-session, no model)', () => {
  const memTasks = listTasks({ tasksDir: MEMORY_DIR });

  test('the default suite never includes memory tasks; the memory suite has 4', () => {
    assert.ok(listTasks().every((t) => t.kind !== 'memory'));
    assert.strictEqual(memTasks.length, 4);
    for (const t of memTasks) {
      assert.strictEqual(sessionPrompts(t).length, 2, `${t.id} needs two sessions`);
      assert.ok(t.pitfalls.length >= 1);
    }
  });

  for (const t of memTasks) {
    test(`${t.id}: fixture fails, solution passes and trips nothing, naive answer is caught`, () => {
      const r = selfTestTask(t);
      assert.ok(r.ok, r.problems.join('\n'));
    });
  }

  test('parseAuditLog keeps pitfall ids and ignores junk', () => {
    assert.deepStrictEqual(parseAuditLog('{"pitfall":"a"}\nnot json\n\n{"x":1}\n{"pitfall":"b"}\n'), ['a', 'b']);
    assert.deepStrictEqual(parseAuditLog(''), []);
  });

  test('addedLines skips file headers and context', () => {
    const diff = '--- a/x\n+++ b/x\n@@\n keep\n-old\n+new line\n++plus';
    assert.deepStrictEqual(addedLines(diff), ['new line', '+plus']);
  });

  test('pitfallsHit: audit ids and diff patterns', () => {
    const pitfalls = [{ id: 'a' }, { id: 'b', diffPattern: 'uuid' }, { id: 'c' }];
    const hit = pitfallsHit({ pitfalls, audit: ['a', 'zzz'], addedLines: ['const k = randomUUID()'] });
    assert.deepStrictEqual([...hit].sort(), ['a', 'b']);
  });

  test('compareSessions counts a pitfall hit in both sessions as a repeat', () => {
    const pitfalls = [{ id: 'a' }, { id: 'b' }];
    const c = compareSessions({
      pitfalls,
      s1: { audit: ['a', 'a'], addedLines: [] },
      s2: { audit: ['a', 'b'], addedLines: [] },
    });
    assert.deepStrictEqual(c.repeated, ['a']);
    assert.strictEqual(c.repeatedMistakes, 1);
    assert.strictEqual(c.newMistakes, 1);
    assert.strictEqual(c.s1Hit, true);
    assert.deepStrictEqual(c.events, { s1: 2, s2: 2 });
    const none = compareSessions({ pitfalls, s1: { audit: [], addedLines: [] }, s2: { audit: ['a'], addedLines: [] } });
    assert.strictEqual(none.s1Hit, false);
    assert.strictEqual(none.repeatedMistakes, 0);
  });

  test('with+nm plumbing: grok mcp add args, per-run brain env, install override', () => {
    assert.deepStrictEqual(grok.mcpAdd({ name: MCP_SERVER_NAME, bin: '/x/nmem-mcp', env: nmRunEnv('/tmp/brain') }), [
      'mcp',
      'add',
      '--scope',
      'user',
      '-e',
      'NEURALMEMORY_DIR=/tmp/brain',
      '-e',
      'NMEM_BRAIN=bench',
      'neural-memory',
      '/x/nmem-mcp',
    ]);
    assert.strictEqual(claude.mcpAdd, undefined);
    assert.match(NM_PROMPT, /nmem_recall/);
    assert.throws(
      () => resolveNm({ env: { RUNE_BENCH_NMEM_MCP: '/definitely/not/here' }, install: false }),
      /does not exist/,
    );
    assert.strictEqual(
      resolveNm({ env: { RUNE_BENCH_NMEM_MCP: process.execPath }, install: false }).bin,
      process.execPath,
    );
  });

  const row = (arm, rep, o = {}) => ({
    task: 'm1-batch-limit',
    arm,
    rep,
    parsed: true,
    correct: true,
    hiddenPassed: 5,
    hiddenTotal: 5,
    tokens: 1000,
    costUsd: 0.5,
    wallMs: 60000,
    s1Hit: true,
    repeatedMistakes: 0,
    ...o,
  });

  test('memory report: smoke label, per-arm repeated mistakes, projection', () => {
    const data = {
      meta: { suite: 'memory', agent: 'grok', runs: 1, startedAt: '2026-12-09T00:00:00Z' },
      results: [row('without', 1, { repeatedMistakes: 1, correct: false, hiddenPassed: 3 }), row('with+nm', 1)],
    };
    const agg = aggregateMemory(data.results);
    assert.deepStrictEqual(agg.arms, ['without', 'with+nm']);
    assert.strictEqual(agg.byArm.without.repeated, 1);
    assert.strictEqual(agg.byArm['with+nm'].repeated, 0);
    assert.strictEqual(memoryIsSmoke(agg), true);
    const md = renderMemoryTable(data);
    assert.match(md, /SMOKE RUN — not a result/);
    assert.match(md, /\| without \| 1 \| 0\/1 \| 60%/);
    const p = projectFullRun(data, { tasks: 4, runs: 3 });
    assert.strictEqual(p.runsPerArm, 12);
    assert.strictEqual(p.costUsd, 0.5 * 12 * 2);
    const full = {
      meta: data.meta,
      results: [1, 2, 3].flatMap((n) => [row('without', n), row('with', n), row('with+nm', n)]),
    };
    assert.strictEqual(memoryIsSmoke(aggregateMemory(full.results)), false);
    assert.doesNotMatch(renderMemoryTable(full), /SMOKE/);
  });

  test('bench-report refuses --readme for a memory results file (exit 2)', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'rune-bench-mem-report-'));
    try {
      const f = path.join(dir, 'mem.json');
      writeFileSync(
        f,
        JSON.stringify({ meta: { suite: 'memory', tasks: ['m1-batch-limit'] }, results: [row('with', 1)] }),
      );
      const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'bench-report.mjs'), f, '--readme'], {
        encoding: 'utf8',
      });
      assert.strictEqual(r.status, 2, r.stderr);
      assert.match(r.stderr, /memory-suite results never regenerate/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('--suite memory dry-run: three arms by default; with+nm needs an MCP-capable agent', () => {
    const bench = path.join(ROOT, 'scripts', 'bench.mjs');
    const r = spawnSync(process.execPath, [bench, '--suite', 'memory', '--dry-run', '--tasks', 'm1', '--runs', '1'], {
      encoding: 'utf8',
    });
    assert.strictEqual(r.status, 0, r.stderr);
    assert.match(r.stdout, /arms=without\/with\/with\+nm → 3 runs \(6 agent sessions\)/);
    const weekly = spawnSync(process.execPath, [bench, '--dry-run', '--tasks', '01', '--runs', '1'], {
      encoding: 'utf8',
    });
    assert.match(weekly.stdout, /arms=without\/with → 2 runs/, 'the weekly default is unchanged');
    const bad = spawnSync(process.execPath, [bench, '--suite', 'memory', '--agent', 'claude', '--dry-run'], {
      encoding: 'utf8',
    });
    assert.notStrictEqual(bad.status, 0);
    assert.match(bad.stderr, /with\+nm arm needs an agent adapter with MCP support/);
  });

  test('end to end with a fake agent: two sessions per run, repeat detected, nm brain isolated', {
    skip: process.platform === 'win32',
  }, () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'rune-bench-mem-e2e-'));
    try {
      const log = path.join(dir, 'calls.log');
      const fake = path.join(dir, 'fake-grok.mjs');
      const solution = path.join(MEMORY_DIR, 'm1-batch-limit', 'solution');
      writeFileSync(
        fake,
        `#!${process.execPath}
import { appendFileSync, cpSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
const a = process.argv.slice(2);
appendFileSync(${JSON.stringify(log)}, JSON.stringify({ a, brain: process.env.NEURALMEMORY_DIR, audit: process.env.VENDOR_AUDIT_LOG }) + '\\n');
if (a[0] === '--version') { console.log('grok 0.0.0-fake'); process.exit(0); }
if (a[0] === 'plugin' || a[0] === 'mcp') process.exit(0);
const cwd = a[a.indexOf('--cwd') + 1];
const second = /continuation/.test(readFileSync(a[a.indexOf('--prompt-file') + 1], 'utf8'));
// A doc-following agent sends 50 items; the vendor allows 37 and writes the violation to the audit log.
// With a Neural Memory brain, session 2 remembers and does not repeat it.
const remembers = second && process.env.NEURALMEMORY_DIR;
if (!remembers) {
  const { createMessagingClient } = await import(pathToFileURL(cwd + '/vendor/platform.mjs').href);
  await createMessagingClient().sendBatch(Array(50).fill({})).catch(() => {});
}
if (second) cpSync(${JSON.stringify(solution)}, cwd, { recursive: true });
console.log(JSON.stringify({ text: 'ok', usage: { total_tokens: 100 }, num_turns: 1, total_cost_usd: 0.1 }));
`,
      );
      chmodSync(fake, 0o755);
      const out = path.join(dir, 'mem.json');
      const r = spawnSync(
        process.execPath,
        [path.join(ROOT, 'scripts', 'bench.mjs'), '--suite', 'memory', '--tasks', 'm1', '--runs', '1', '--out', out],
        {
          encoding: 'utf8',
          env: (() => {
            const env = { ...process.env };
            delete env.NEURALMEMORY_DIR;
            delete env.VENDOR_AUDIT_LOG;
            return {
              ...env,
              RUNE_BENCH_GROK_BIN: fake,
              RUNE_BENCH_GROK_AUTH: '/nonexistent/auth.json',
              RUNE_BENCH_NMEM_MCP: fake,
            };
          })(),
          timeout: 180000,
        },
      );
      assert.strictEqual(r.status, 0, r.stderr + r.stdout);
      const data = JSON.parse(readFileSync(out, 'utf8'));
      assert.strictEqual(data.meta.suite, 'memory');
      assert.strictEqual(data.results.length, 3);
      const by = Object.fromEntries(data.results.map((x) => [x.arm, x]));
      for (const x of data.results) {
        assert.strictEqual(x.sessions.length, 2);
        assert.strictEqual(x.tokens, 200, 'tokens are summed over both sessions');
        assert.strictEqual(x.correct, true, JSON.stringify(x));
        assert.strictEqual(x.s1Hit, true);
      }
      assert.strictEqual(by.without.repeatedMistakes, 1);
      assert.strictEqual(by.with.repeatedMistakes, 1);
      assert.strictEqual(by['with+nm'].repeatedMistakes, 0);
      const calls = readFileSync(log, 'utf8').trim().split('\n').map(JSON.parse);
      const mcp = calls.filter((c) => c.a[0] === 'mcp');
      assert.strictEqual(mcp.length, 1, 'the nmem MCP server is registered only in the with+nm arm');
      assert.ok(mcp[0].a.includes('neural-memory'));
      const sessions = calls.filter((c) => c.a.includes('--prompt-file'));
      assert.strictEqual(sessions.length, 6);
      assert.strictEqual(
        new Set(sessions.filter((c) => c.brain).map((c) => c.brain)).size,
        1,
        "one brain, shared by that run's two sessions",
      );
      assert.strictEqual(new Set(sessions.map((c) => c.audit)).size, 6, 'one audit log per session');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
