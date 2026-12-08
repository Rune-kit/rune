import assert from 'node:assert';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, describe, test } from 'node:test';
import { runVerify } from '../commands/verify.js';
import {
  countTests,
  detectChecks,
  formatChecksReport,
  runCheck,
  runChecks,
  worktreeKey,
} from '../lib/verify-checks.js';

const NODE = process.execPath;

function tmp(prefix = 'rune-checks-') {
  return mkdtempSync(path.join(os.tmpdir(), prefix));
}

function git(cwd, ...args) {
  return execFileSync('git', args, { cwd, encoding: 'utf-8' });
}

/** A git repo whose checks are a node:test file, configured via .rune/checks.json. */
function repoWithTest(testBody) {
  const root = tmp();
  git(root, 'init', '-q');
  git(root, 'config', 'user.email', 't@example.com');
  git(root, 'config', 'user.name', 't');
  mkdirSync(path.join(root, 'test'));
  mkdirSync(path.join(root, '.rune'));
  writeFileSync(path.join(root, 'test', 'a.test.mjs'), testBody);
  writeFileSync(
    path.join(root, '.rune', 'checks.json'),
    JSON.stringify({ checks: [{ name: 'test', kind: 'test', run: [NODE, '--test', 'test/a.test.mjs'] }] }),
  );
  return root;
}

const PASSING = "import { test } from 'node:test';\ntest('ok', () => {});\n";
const FAILING =
  "import { test } from 'node:test';\nimport assert from 'node:assert';\ntest('bad', () => assert.strictEqual(1, 2));\n";

beforeEach(() => {
  process.env.RUNE_CHECKS_STATE_DIR = tmp('rune-checks-state-');
});

describe('detectChecks', () => {
  test('package.json: typecheck, lint and test scripts', () => {
    const root = tmp();
    writeFileSync(
      path.join(root, 'package.json'),
      JSON.stringify({ scripts: { typecheck: 'tsc --noEmit', lint: 'biome check .', test: 'node --test' } }),
    );
    const plan = detectChecks(root);
    assert.deepStrictEqual(
      plan.checks.map((c) => [c.name, c.args.join(' ')]),
      [
        ['typecheck', 'run typecheck'],
        ['lint', 'run lint'],
        ['test', 'run test'],
      ],
    );
  });

  test("npm's placeholder test script is not a test suite", () => {
    const root = tmp();
    writeFileSync(
      path.join(root, 'package.json'),
      JSON.stringify({ scripts: { test: 'echo "Error: no test specified" && exit 1' } }),
    );
    assert.deepStrictEqual(detectChecks(root).checks, []);
  });

  test('tsconfig without a typecheck script → local tsc, reported missing when not installed', () => {
    const root = tmp();
    writeFileSync(path.join(root, 'package.json'), '{}');
    writeFileSync(path.join(root, 'tsconfig.json'), '{}');
    const [check] = detectChecks(root).checks;
    assert.strictEqual(check.name, 'typecheck');
    assert.match(String(check.missing), /typescript/);
  });

  test('pnpm lockfile selects pnpm', () => {
    const root = tmp();
    writeFileSync(path.join(root, 'package.json'), JSON.stringify({ scripts: { lint: 'x' } }));
    writeFileSync(path.join(root, 'pnpm-lock.yaml'), '');
    assert.strictEqual(detectChecks(root).checks[0].cmd, 'pnpm');
  });

  test('python: ruff/mypy/pytest detected, missing tools reported (empty PATH)', () => {
    const root = tmp();
    writeFileSync(path.join(root, 'pyproject.toml'), '[tool.ruff]\n[tool.mypy]\n[tool.pytest.ini_options]\n');
    const plan = detectChecks(root, { env: { PATH: '' } });
    assert.deepStrictEqual(
      plan.checks.map((c) => c.name),
      ['lint', 'typecheck', 'test'],
    );
    assert.ok(plan.checks.every((c) => c.missing));
  });

  test('go.mod → vet + test', () => {
    const root = tmp();
    writeFileSync(path.join(root, 'go.mod'), 'module x\n');
    assert.deepStrictEqual(
      detectChecks(root, { env: { PATH: '' } }).checks.map((c) => c.args.join(' ')),
      ['vet ./...', 'test ./...'],
    );
  });

  test('.rune/checks.json overrides detection; enabled:false turns checks off', () => {
    const root = tmp();
    mkdirSync(path.join(root, '.rune'));
    writeFileSync(path.join(root, 'package.json'), JSON.stringify({ scripts: { test: 'jest' } }));
    writeFileSync(
      path.join(root, '.rune', 'checks.json'),
      JSON.stringify({ checks: [{ name: 'unit', run: 'make test', kind: 'test' }] }),
    );
    const plan = detectChecks(root);
    assert.strictEqual(plan.source, '.rune/checks.json');
    assert.deepStrictEqual(
      plan.checks.map((c) => [c.name, c.run]),
      [['unit', 'make test']],
    );
    writeFileSync(path.join(root, '.rune', 'checks.json'), JSON.stringify({ enabled: false }));
    assert.strictEqual(detectChecks(root).enabled, false);
  });
});

describe('countTests', () => {
  for (const [label, out, n] of [
    ['node:test spec', 'ℹ tests 12\nℹ pass 12', 12],
    ['node:test tap', '# tests 3\n# pass 3', 3],
    ['jest', 'Tests:       1 failed, 4 passed, 5 total', 5],
    ['vitest', ' Tests  7 passed (7)', 7],
    ['mocha', '  9 passing (20ms)', 9],
    ['pytest', '==== 4 passed, 1 failed in 0.1s ====', 5],
    ['cargo', 'test result: ok. 3 passed; 0 failed; 0 ignored\ntest result: ok. 2 passed; 0 failed;', 5],
    ['go', 'ok  \texample.com/a\t0.1s\n?   \texample.com/b\t[no test files]', 1],
    ['go, nothing ran', '?   \texample.com/b\t[no test files]', 0],
    ['unknown runner', 'all good', null],
  ]) {
    test(label, () => assert.strictEqual(countTests(out, 0), n));
  }
  test('pytest exit 5 (no tests collected) counts as 0', () => {
    assert.strictEqual(countTests('collected 0 items\nno tests ran in 0.01s', 5), 0);
  });
});

describe('runCheck', () => {
  test('missing tool → skip with the reason, never a pass', () => {
    const r = runCheck(tmp(), { name: 'lint', kind: 'lint', cmd: 'ruff', args: ['check'], missing: 'ruff' });
    assert.strictEqual(r.status, 'skip');
    assert.match(r.reason, /ruff not installed/);
  });

  test('exceeding the timeout → timeout, not pass or fail', () => {
    const r = runCheck(
      tmp(),
      { name: 'slow', kind: 'other', run: [NODE, '-e', 'setTimeout(() => {}, 10000)'] },
      { timeoutMs: 300 },
    );
    assert.strictEqual(r.status, 'timeout');
  });
});

describe('runChecks', () => {
  test('passing suite → ok with the test count', () => {
    const root = repoWithTest(PASSING);
    const r = runChecks(root);
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.checks[0].status, 'pass');
    assert.strictEqual(r.checks[0].count, 1);
  });

  test('failing suite → not ok, with the last output lines', () => {
    const r = runChecks(repoWithTest(FAILING));
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.checks[0].status, 'fail');
    assert.match(r.checks[0].tail, /1 !== 2|expected: 2/);
    assert.match(formatChecksReport(r), /checks RED/);
  });

  test('a suite that runs zero tests is a FAIL', () => {
    const root = repoWithTest(PASSING);
    // A runner that exits 0 after running nothing (what a mistyped glob produces).
    writeFileSync(
      path.join(root, '.rune', 'checks.json'),
      JSON.stringify({ checks: [{ name: 'test', kind: 'test', run: [NODE, '-e', "console.log('ℹ tests 0')"] }] }),
    );
    const r = runChecks(root);
    assert.strictEqual(r.ok, false);
    assert.match(r.checks[0].reason, /0 tests ran/);
  });

  test('unchanged tree reuses the cached result; an edit re-runs; .rune/ edits do not', () => {
    const root = repoWithTest(PASSING);
    assert.strictEqual(runChecks(root).cached, false);
    assert.strictEqual(runChecks(root).cached, true);
    writeFileSync(path.join(root, '.rune', 'notes.md'), 'scratch');
    assert.strictEqual(runChecks(root).cached, true, '.rune/ is excluded from the cache key');
    writeFileSync(path.join(root, 'test', 'a.test.mjs'), FAILING);
    const r = runChecks(root);
    assert.strictEqual(r.cached, false);
    assert.strictEqual(r.ok, false);
  });

  test('worktreeKey never touches the real git index', () => {
    const root = repoWithTest(PASSING);
    git(root, 'add', '-A');
    git(root, 'commit', '-qm', 'init');
    writeFileSync(path.join(root, 'new.txt'), 'untracked');
    const before = readFileSync(path.join(root, '.git', 'index'));
    const key = worktreeKey(root);
    assert.match(key, /^[0-9a-f]{40}$/);
    assert.deepStrictEqual(readFileSync(path.join(root, '.git', 'index')), before);
    assert.strictEqual(git(root, 'status', '--porcelain').trim(), '?? new.txt');
  });

  test('outside a git repo there is no cache key and checks still run', () => {
    const root = tmp();
    mkdirSync(path.join(root, '.rune'));
    writeFileSync(path.join(root, 'a.test.mjs'), PASSING);
    writeFileSync(
      path.join(root, '.rune', 'checks.json'),
      JSON.stringify({ checks: [{ name: 'test', kind: 'test', run: [NODE, '--test', 'a.test.mjs'] }] }),
    );
    const r = runChecks(root);
    assert.strictEqual(r.tree, null);
    assert.strictEqual(r.ok, true);
  });
});

describe('rune verify --checks', () => {
  function io() {
    let out = '';
    let err = '';
    return {
      stdout: { write: (s) => (out += s) },
      stderr: { write: (s) => (err += s) },
      out: () => out,
      err: () => err,
    };
  }

  test('exit 0 when green, 2 when red, JSON on --json', async () => {
    const green = io();
    assert.strictEqual(await runVerify(repoWithTest(PASSING), { checks: true }, green), 0);
    assert.match(green.out(), /checks GREEN/);
    const red = io();
    assert.strictEqual(await runVerify(repoWithTest(FAILING), { checks: true, json: true }, red), 2);
    assert.strictEqual(JSON.parse(red.out()).ok, false);
  });

  test('cannot be combined with other modes', async () => {
    const x = io();
    assert.strictEqual(await runVerify(tmp(), { checks: true, integrity: true }, x), 1);
    assert.match(x.err(), /cannot be combined/);
  });
});
