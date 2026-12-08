import assert from 'node:assert';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { claude, codex, GROK_IMPORT_FLAGS, getAgent, grok } from '../lib/bench-agents.mjs';
import { listTasks, parseTapSummary, selfTestTask } from '../lib/bench-grade.mjs';
import {
  aggregate,
  delta,
  README_END,
  README_START,
  readmeEligibility,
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
