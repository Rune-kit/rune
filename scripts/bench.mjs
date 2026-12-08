#!/usr/bin/env node
// bench — with-Rune vs without-Rune benchmark on bench/tasks, graded by hidden tests.
//
// For every task × repeat × arm (arms interleaved so drift hits both alike):
//   1. copy the task fixture to a temp dir, git init + commit (so Rune's gates see a diff)
//   2. fresh isolated agent home; "with" arm adds Rune from this checkout
//   3. run the agent headless on the task prompt (stdin closed, timeout)
//   4. copy the hidden tests in and grade; record tokens / cost / time / turns / pass
// Results are appended to the --out JSON after every run, so a partial run keeps its data.
//
//   node scripts/bench.mjs --agent grok --runs 3                    # full run
//   node scripts/bench.mjs --tasks 01,02 --runs 1 --out smoke.json  # smoke
//   node scripts/bench.mjs --dry-run                                # print the plan only
//
// No API key is used: the agent CLI must already be logged in on this machine.

import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { getAgent } from './lib/bench-agents.mjs';
import { gradeWorkdir, listTasks, prepareWorkdir, ROOT } from './lib/bench-grade.mjs';

export const PROMPT_SUFFIX = [
  '',
  '---',
  'Work only inside the current directory. It is a small Node.js project with no dependencies; run its tests with `npm test`.',
  'Do not ask questions — make reasonable decisions and finish the task completely.',
].join('\n');

const { values } = parseArgs({
  options: {
    agent: { type: 'string', default: 'grok' },
    model: { type: 'string' },
    runs: { type: 'string', default: '3' },
    tasks: { type: 'string' },
    arms: { type: 'string', default: 'without,with' },
    out: { type: 'string' },
    'max-turns': { type: 'string', default: '60' },
    'timeout-min': { type: 'string', default: '20' },
    'rune-dir': { type: 'string' },
    keep: { type: 'boolean' },
    'dry-run': { type: 'boolean' },
  },
});

const agent = getAgent(values.agent);
const runs = Math.max(1, Number(values.runs) || 1);
const arms = values.arms.split(',').map((s) => s.trim());
const tasks = listTasks({ filter: values.tasks });
const runeDir = path.resolve(values['rune-dir'] || ROOT);
const timeoutMs = Number(values['timeout-min']) * 60_000;
const maxTurns = Number(values['max-turns']);
const model = values.model || agent.defaultModel;
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const outFile = path.resolve(values.out || path.join(ROOT, 'bench', 'results', `${stamp}-${agent.name}.json`));

const plan = [];
for (let rep = 1; rep <= runs; rep++) {
  for (const task of tasks) {
    const order = rep % 2 ? arms : [...arms].reverse();
    for (const arm of order) plan.push({ task, arm, rep });
  }
}

if (values['dry-run']) {
  console.log(`agent=${agent.name} model=${model} runs=${runs} arms=${arms.join('/')} → ${plan.length} runs`);
  for (const p of plan) console.log(`  ${p.task.id} · ${p.arm} · #${p.rep}`);
  process.exit(0);
}

function runeVersion() {
  try {
    return JSON.parse(readFileSync(path.join(runeDir, 'package.json'), 'utf8')).version;
  } catch {
    return null;
  }
}

function agentVersion() {
  const r = spawnSync(agent.bin(), ['--version'], {
    encoding: 'utf8',
    timeout: 30_000,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return (r.stdout || '').trim().split('\n')[0] || null;
}

function gitCommit(cwd) {
  const r = spawnSync('git', ['rev-parse', 'HEAD'], { cwd, encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : null;
}

function git(cwd, args) {
  spawnSync('git', ['-c', 'user.name=rune-bench', '-c', 'user.email=bench@rune.invalid', ...args], {
    cwd,
    stdio: 'ignore',
  });
}

function runProcess(bin, args, { cwd, env, timeout }) {
  return new Promise((resolve) => {
    const started = Date.now();
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    const child = spawn(bin, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, timeout);
    child.stdout.on('data', (d) => {
      stdout += d;
    });
    child.stderr.on('data', (d) => {
      stderr += d;
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      resolve({ code: null, stdout, stderr: `${stderr}${err.message}`, wallMs: Date.now() - started, timedOut });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr, wallMs: Date.now() - started, timedOut });
    });
  });
}

async function runOne({ task, arm, rep }) {
  const scratch = mkdtempSync(path.join(tmpdir(), 'rune-bench-run-'));
  const home = path.join(scratch, 'home');
  mkdirSync(home);
  const work = prepareWorkdir(task, { parent: scratch });
  const withRune = arm === 'with';
  const env = agent.isolatedEnv(home);
  const record = { task: task.id, difficulty: task.difficulty, arm, rep, startedAt: new Date().toISOString() };
  try {
    if (withRune && agent.installRuneInWorkdir) {
      for (const step of agent.installRuneInWorkdir(runeDir))
        spawnSync(step.bin, step.args, { cwd: work, env, stdio: 'ignore', timeout: 120_000 });
    }
    git(work, ['init', '-q']);
    git(work, ['add', '-A']);
    git(work, ['commit', '-qm', 'fixture']);
    if (withRune) {
      for (const step of agent.installRune(runeDir)) {
        const r = spawnSync(agent.bin(env), step.args, {
          cwd: work,
          env,
          encoding: 'utf8',
          timeout: 300_000,
          stdio: ['ignore', 'pipe', 'pipe'],
        });
        if (r.status !== 0)
          throw new Error(
            `Rune install failed: ${(r.stderr || r.stdout || '').trim().split('\n').slice(-3).join(' | ')}`,
          );
      }
    }
    const prompt = `${task.prompt}\n${PROMPT_SUFFIX}`;
    const promptFile = path.join(scratch, 'prompt.md');
    writeFileSync(promptFile, prompt);
    const args = agent.command({ prompt, promptFile, cwd: work, model, maxTurns, withRune, runeDir });
    const res = await runProcess(agent.bin(env), args, { cwd: work, env, timeout: timeoutMs });
    const parsed = agent.parse(res.stdout);
    const grade = gradeWorkdir(task, work);
    Object.assign(record, {
      exitCode: res.code,
      timedOut: res.timedOut,
      wallMs: res.wallMs,
      tokens: parsed?.tokens ?? null,
      inputTokens: parsed?.inputTokens ?? null,
      outputTokens: parsed?.outputTokens ?? null,
      costUsd: parsed?.costUsd ?? null,
      turns: parsed?.turns ?? null,
      stopReason: parsed?.stopReason ?? null,
      parsed: Boolean(parsed),
      correct: grade.ok,
      hiddenPassed: grade.passed,
      hiddenTotal: grade.total,
    });
    if (!parsed)
      record.error = `unparseable agent output: ${(res.stderr || res.stdout).trim().split('\n').slice(-3).join(' | ').slice(0, 300)}`;
  } catch (err) {
    record.error = String(err.message || err).slice(0, 500);
    record.correct = false;
  } finally {
    if (values.keep) record.workDir = work;
    else rmSync(scratch, { recursive: true, force: true });
  }
  return record;
}

const meta = {
  agent: agent.name,
  agentVersion: agentVersion(),
  model,
  runs,
  arms,
  tasks: tasks.map((t) => t.id),
  rune: { version: runeVersion(), commit: gitCommit(runeDir) },
  node: process.version,
  platform: `${process.platform}-${process.arch}`,
  maxTurns,
  timeoutMs,
  startedAt: new Date().toISOString(),
};
const results = [];
mkdirSync(path.dirname(outFile), { recursive: true });
const save = () => writeFileSync(outFile, `${JSON.stringify({ meta, results }, null, 2)}\n`);
save();
console.log(`bench: ${plan.length} runs (${agent.name}, ${model}) → ${outFile}`);
for (const [i, p] of plan.entries()) {
  const r = await runOne(p);
  results.push(r);
  meta.finishedAt = new Date().toISOString();
  save();
  const cost = r.costUsd != null ? `$${r.costUsd.toFixed(3)}` : '-';
  console.log(
    `[${i + 1}/${plan.length}] ${p.task.id} ${p.arm.padEnd(7)} #${p.rep} ${r.correct ? 'PASS' : 'FAIL'} ${r.hiddenPassed ?? 0}/${r.hiddenTotal ?? 0} tokens=${r.tokens ?? '-'} cost=${cost} time=${Math.round((r.wallMs || 0) / 1000)}s${r.error ? ` error=${r.error}` : ''}`,
  );
}
console.log(`done → ${outFile}`);
