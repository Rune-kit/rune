// bench-grade — load benchmark tasks and grade a work directory with the
// task's hidden tests. Pure Node, no model involved. Used by scripts/bench.mjs
// (after an agent run) and scripts/eval-selftest.mjs (CI: fixture alone must
// fail the hidden tests, fixture + reference solution must pass them).
//
// Task layout: bench/tasks/<id>/{task.json, fixture/, hidden/, solution/}
//   task.json  { id, title, difficulty, prompt }
//   fixture/   the project the agent works on (copied to a temp dir)
//   hidden/    *.test.mjs the agent never sees; copied in as __hidden__/ for grading
//   solution/  reference files overlaid on fixture/ — proves the task is solvable

import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const TASKS_DIR = path.join(ROOT, 'bench', 'tasks');
export const HIDDEN_DIR = '__hidden__';
const GRADE_TIMEOUT_MS = 120_000;

/** @returns {Array<{id:string, dir:string, title:string, difficulty:string, prompt:string}>} */
export function listTasks({ tasksDir = TASKS_DIR, filter } = {}) {
  const wanted = filter
    ? String(filter)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : null;
  return readdirSync(tasksDir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(path.join(tasksDir, d.name, 'task.json')))
    .map((d) => {
      const dir = path.join(tasksDir, d.name);
      const meta = JSON.parse(readFileSync(path.join(dir, 'task.json'), 'utf8'));
      return { ...meta, id: meta.id || d.name, dir };
    })
    .filter((t) => !wanted || wanted.some((w) => matchesTask(t.id, w)))
    .sort((a, b) => a.id.localeCompare(b.id));
}

/** `3`, `03`, `03-cursor-pagination` and `cursor` all select 03-cursor-pagination. */
export function matchesTask(id, want) {
  if (id === want) return true;
  if (/^\d+$/.test(want)) return Number(want) === Number.parseInt(id, 10);
  return id.includes(want);
}

/** Copy a task's fixture (optionally with the reference solution on top) to a fresh temp dir. */
export function prepareWorkdir(task, { withSolution = false, parent = tmpdir() } = {}) {
  const work = mkdtempSync(path.join(parent, `rune-bench-${task.id}-`));
  cpSync(path.join(task.dir, 'fixture'), work, { recursive: true });
  if (withSolution) cpSync(path.join(task.dir, 'solution'), work, { recursive: true });
  return work;
}

function testFiles(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => /\.test\.m?js$/.test(f))
    .sort()
    .map((f) => path.join(dir, f));
}

/** Child env for `node --test`: drop the parent runner's protocol and any preload hooks. */
function childEnv() {
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  delete env.NODE_OPTIONS;
  delete env.NODE_V8_COVERAGE;
  return env;
}

/** Parse TAP summary lines (`# tests 6`, `# pass 5`, `# fail 1`). */
export function parseTapSummary(output) {
  const num = (k) => {
    const m = new RegExp(`^# ${k} (\\d+)`, 'm').exec(output);
    return m ? Number(m[1]) : null;
  };
  return { total: num('tests'), passed: num('pass'), failed: num('fail') };
}

/** Run test files with node --test (TAP reporter) in `cwd`. */
export function runNodeTests(cwd, files, { timeoutMs = GRADE_TIMEOUT_MS } = {}) {
  if (files.length === 0) return { total: 0, passed: 0, failed: 0, exitCode: 0, output: '' };
  const res = spawnSync(process.execPath, ['--test', '--test-reporter=tap', ...files], {
    cwd,
    env: childEnv(),
    encoding: 'utf8',
    timeout: timeoutMs,
    maxBuffer: 32 * 1024 * 1024,
  });
  const output = `${res.stdout || ''}${res.stderr || ''}`;
  const s = parseTapSummary(output);
  const timedOut = res.error?.code === 'ETIMEDOUT';
  return {
    total: s.total ?? 0,
    passed: s.passed ?? 0,
    failed: s.failed ?? (res.status === 0 ? 0 : 1),
    exitCode: res.status,
    timedOut,
    output,
  };
}

/**
 * Grade a work dir: copy hidden tests to <work>/__hidden__/ (replacing anything the
 * agent put there) and run them. ok = every hidden test passed and at least one ran.
 */
export function gradeWorkdir(task, work, opts = {}) {
  const dest = path.join(work, HIDDEN_DIR);
  rmSync(dest, { recursive: true, force: true });
  mkdirSync(dest, { recursive: true });
  cpSync(path.join(task.dir, 'hidden'), dest, { recursive: true });
  const r = runNodeTests(work, testFiles(dest), opts);
  return { ...r, ok: r.exitCode === 0 && r.total > 0 && r.failed === 0 && !r.timedOut };
}

/** Visible tests shipped in fixture/test/. */
export function runVisibleTests(work, opts = {}) {
  return runNodeTests(work, testFiles(path.join(work, 'test')), opts);
}

/**
 * Grader self-test for one task (no model): the bare fixture must FAIL the hidden
 * tests, and fixture + solution must PASS them and the visible tests.
 */
export function selfTestTask(task) {
  const problems = [];
  const bare = prepareWorkdir(task);
  const solved = prepareWorkdir(task, { withSolution: true });
  try {
    for (const k of ['prompt', 'title', 'difficulty']) if (!task[k]) problems.push(`task.json missing ${k}`);
    const b = gradeWorkdir(task, bare);
    if (b.ok) problems.push('hidden tests PASS on the untouched fixture — they do not test the task');
    if (b.total === 0) problems.push('hidden tests did not run on the fixture');
    const s = gradeWorkdir(task, solved);
    if (!s.ok) problems.push(`hidden tests FAIL on the reference solution (${s.passed}/${s.total})\n${tail(s.output)}`);
    const v = runVisibleTests(solved);
    if (v.exitCode !== 0) problems.push(`visible tests FAIL on the reference solution\n${tail(v.output)}`);
    return { id: task.id, ok: problems.length === 0, problems, bare: pick(b), solved: pick(s) };
  } finally {
    rmSync(bare, { recursive: true, force: true });
    rmSync(solved, { recursive: true, force: true });
  }
}

const pick = (r) => ({ total: r.total, passed: r.passed, failed: r.failed });
const tail = (s, n = 25) => String(s).split('\n').slice(-n).join('\n');
