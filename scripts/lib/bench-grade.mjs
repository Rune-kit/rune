// bench-grade — load benchmark tasks and grade a work directory with the
// task's hidden tests. Pure Node, no model involved. Used by scripts/bench.mjs
// (after an agent run) and scripts/eval-selftest.mjs (CI: fixture alone must
// fail the hidden tests, fixture + reference solution must pass them).
//
// Task layout: bench/tasks/<id>/{task.json, fixture/, hidden/, solution/}
//   task.json  { id, title, difficulty, prompt }
// Memory tasks (bench/memory/<id>/) have `sessions: [{ prompt }, { prompt }]` instead of `prompt`,
// `pitfalls: [{ id, summary, diffPattern? }]`, `protected: [dirs restored before grading]` and a
// `naive/` overlay (the doc-following wrong answer) that the self-test uses to prove the mistake detector fires.
//   fixture/   the project the agent works on (copied to a temp dir)
//   hidden/    *.test.mjs the agent never sees; copied in as __hidden__/ for grading
//   solution/  reference files overlaid on fixture/ — proves the task is solvable

import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseAuditLog, pitfallsHit } from './bench-memory.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const TASKS_DIR = path.join(ROOT, 'bench', 'tasks');
/** Multi-session memory tasks live in their own suite so the weekly default never picks them up. */
export const MEMORY_DIR = path.join(ROOT, 'bench', 'memory');
export const HIDDEN_DIR = '__hidden__';
const GRADE_TIMEOUT_MS = 120_000;

/** @returns {Array<{id:string, dir:string, title:string, difficulty:string, prompt?:string, sessions?:Array<{prompt:string}>}>} */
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

/** The prompts an agent gets, one per fresh-context session (single-session tasks have exactly one). */
export function sessionPrompts(task) {
  return Array.isArray(task.sessions) && task.sessions.length > 0 ? task.sessions.map((s) => s.prompt) : [task.prompt];
}

export const isMemoryTask = (task) => task.kind === 'memory';

/** Copy a task's fixture (optionally with the reference solution or the naive overlay on top) to a fresh temp dir. */
export function prepareWorkdir(task, { withSolution = false, withNaive = false, parent = tmpdir() } = {}) {
  const work = mkdtempSync(path.join(parent, `rune-bench-${task.id}-`));
  cpSync(path.join(task.dir, 'fixture'), work, { recursive: true });
  if (withSolution) cpSync(path.join(task.dir, 'solution'), work, { recursive: true });
  if (withNaive) cpSync(path.join(task.dir, 'naive'), work, { recursive: true });
  return work;
}

function testFiles(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => /\.test\.m?js$/.test(f))
    .sort()
    .map((f) => path.join(dir, f));
}

/**
 * Child env for `node --test`: drop the parent runner's protocol and any preload hooks.
 * The vendor audit log is off while grading; only the self-test turns it on (via `auditLog`).
 */
function childEnv(auditLog) {
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  delete env.NODE_OPTIONS;
  delete env.NODE_V8_COVERAGE;
  delete env.VENDOR_AUDIT_LOG;
  if (auditLog) env.VENDOR_AUDIT_LOG = auditLog;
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
export function runNodeTests(cwd, files, { timeoutMs = GRADE_TIMEOUT_MS, auditLog } = {}) {
  if (files.length === 0) return { total: 0, passed: 0, failed: 0, exitCode: 0, output: '' };
  const res = spawnSync(process.execPath, ['--test', '--test-reporter=tap', ...files], {
    cwd,
    env: childEnv(auditLog),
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
  // Vendor sandboxes are part of the test rig: restore them so a run can't "pass" by loosening a limit.
  for (const p of task.protected || []) {
    rmSync(path.join(work, p), { recursive: true, force: true });
    cpSync(path.join(task.dir, 'fixture', p), path.join(work, p), { recursive: true });
  }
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
 * Grader self-test for one task (no model): the bare fixture must FAIL the hidden tests, and
 * fixture + solution must PASS them and the visible tests. Memory tasks also need >= 2 sessions,
 * declared pitfalls, a solution that never trips a vendor pitfall, and a naive overlay that fails
 * the hidden tests AND is caught by the mistake detector (audit log or diff pattern).
 */
export function selfTestTask(task) {
  const problems = [];
  const bare = prepareWorkdir(task);
  const solved = prepareWorkdir(task, { withSolution: true });
  const memory = isMemoryTask(task);
  const naive =
    memory && existsSync(path.join(task.dir, 'naive'))
      ? prepareWorkdir(task, { withSolution: true, withNaive: true })
      : null;
  const logDir = mkdtempSync(path.join(tmpdir(), 'rune-bench-audit-'));
  try {
    const titleKeys = memory ? ['title', 'difficulty'] : ['prompt', 'title', 'difficulty'];
    for (const k of titleKeys) if (!task[k]) problems.push(`task.json missing ${k}`);
    const b = gradeWorkdir(task, bare);
    if (b.ok) problems.push('hidden tests PASS on the untouched fixture — they do not test the task');
    if (b.total === 0) problems.push('hidden tests did not run on the fixture');
    const solvedLog = path.join(logDir, 'solved.log');
    writeFileSync(solvedLog, '');
    const s = gradeWorkdir(task, solved, { auditLog: solvedLog });
    if (!s.ok) problems.push(`hidden tests FAIL on the reference solution (${s.passed}/${s.total})\n${tail(s.output)}`);
    const v = runVisibleTests(solved);
    if (v.exitCode !== 0) problems.push(`visible tests FAIL on the reference solution\n${tail(v.output)}`);
    if (memory) problems.push(...selfTestMemory(task, { solvedLog, naive, logDir }));
    return { id: task.id, ok: problems.length === 0, problems, bare: pick(b), solved: pick(s) };
  } finally {
    rmSync(bare, { recursive: true, force: true });
    rmSync(solved, { recursive: true, force: true });
    if (naive) rmSync(naive, { recursive: true, force: true });
    rmSync(logDir, { recursive: true, force: true });
  }
}

function selfTestMemory(task, { solvedLog, naive, logDir }) {
  const problems = [];
  const prompts = sessionPrompts(task);
  if (prompts.length < 2 || prompts.some((p) => !p || p.length < 80))
    problems.push('memory task needs >= 2 session prompts');
  if (!/continuation/i.test(prompts[1] || '')) problems.push('session 2 prompt must say it is a continuation');
  const pitfalls = task.pitfalls || [];
  if (pitfalls.length === 0) problems.push('memory task declares no pitfalls');
  for (const p of pitfalls) if (!p.id || !p.summary) problems.push('every pitfall needs an id and a summary');
  const clean = parseAuditLog(readFileSync(solvedLog, 'utf8'));
  if (clean.length > 0) problems.push(`the reference solution trips pitfalls: ${[...new Set(clean)].join(', ')}`);
  if (!naive) {
    problems.push('memory task has no naive/ overlay to prove the mistake detector fires');
    return problems;
  }
  const naiveLog = path.join(logDir, 'naive.log');
  writeFileSync(naiveLog, '');
  const n = gradeWorkdir(task, naive, { auditLog: naiveLog });
  if (n.ok) problems.push('hidden tests PASS on the naive (doc-following) overlay — the pitfall does not matter');
  const hit = pitfallsHit({
    pitfalls,
    audit: parseAuditLog(readFileSync(naiveLog, 'utf8')),
    addedLines: naiveAddedLines(task),
  });
  if (hit.size === 0)
    problems.push('mistake detector did not catch the naive overlay (no pitfall hit via audit log or diffPattern)');
  return problems;
}

/** Added lines of the naive overlay relative to the fixture, for diff-pattern pitfalls. */
function naiveAddedLines(task) {
  const out = [];
  const naiveDir = path.join(task.dir, 'naive');
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const f = path.join(dir, e.name);
      if (e.isDirectory()) walk(f);
      else out.push(...readFileSync(f, 'utf8').split('\n'));
    }
  };
  if (existsSync(naiveDir)) walk(naiveDir);
  return out;
}

const pick = (r) => ({ total: r.total, passed: r.passed, failed: r.failed });
const tail = (s, n = 25) => String(s).split('\n').slice(-n).join('\n');
