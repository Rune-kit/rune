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
// Memory suite (opt-in, never part of the weekly run): bench/memory/ has multi-session tasks. Each run is
// TWO agent sessions in the same repo, each with a fresh agent context; session 1 hits a project-specific
// pitfall, session 2 must carry on without repeating it. Arms: without, with (Rune), with+nm (Rune + a
// fresh, isolated Neural Memory brain per run, `nmem-mcp` over MCP). Hidden tests grade the final state;
// repeated mistakes are counted from the vendor audit log (see scripts/lib/bench-memory.mjs).
//
//   node scripts/bench.mjs --suite memory --runs 1 --tasks m1 --out smoke.json
//   node scripts/bench.mjs --suite memory --arms without,with,with+nm --runs 3
//
// No API key is used: the agent CLI must already be logged in on this machine.

import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { getAgent } from './lib/bench-agents.mjs';
import { gradeWorkdir, listTasks, MEMORY_DIR, prepareWorkdir, ROOT, sessionPrompts } from './lib/bench-grade.mjs';
import { addedLines, compareSessions, parseAuditLog } from './lib/bench-memory.mjs';
import { MCP_SERVER_NAME, NM_PROMPT, nmRunEnv, resolveNm } from './lib/bench-nm.mjs';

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
    suite: { type: 'string', default: 'tasks' },
    arms: { type: 'string' },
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
const memorySuite = values.suite === 'memory';
if (!memorySuite && values.suite !== 'tasks') throw new Error(`unknown --suite "${values.suite}" (tasks | memory)`);
const arms = (values.arms || (memorySuite ? 'without,with,with+nm' : 'without,with')).split(',').map((s) => s.trim());
for (const a of arms)
  if (!['without', 'with', 'with+nm'].includes(a)) throw new Error(`unknown arm "${a}" (without | with | with+nm)`);
if (arms.includes('with+nm') && !agent.mcpAdd)
  throw new Error(
    `the with+nm arm needs an agent adapter with MCP support; "${agent.name}" has none (use --agent grok)`,
  );
const tasks = listTasks({ filter: values.tasks, ...(memorySuite ? { tasksDir: MEMORY_DIR } : {}) });
const runeDir = path.resolve(values['rune-dir'] || ROOT);
const timeoutMs = Number(values['timeout-min']) * 60_000;
const maxTurns = Number(values['max-turns']);
const model = values.model || agent.defaultModel;
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const outFile = path.resolve(
  values.out || path.join(ROOT, 'bench', 'results', `${memorySuite ? 'memory-' : ''}${stamp}-${agent.name}.json`),
);

const plan = [];
for (let rep = 1; rep <= runs; rep++) {
  for (const task of tasks) {
    const order = rep % 2 ? arms : [...arms].reverse();
    for (const arm of order) plan.push({ task, arm, rep });
  }
}

if (values['dry-run']) {
  console.log(
    `agent=${agent.name} model=${model} suite=${values.suite} runs=${runs} arms=${arms.join('/')} → ${plan.length} runs (${plan.length * (tasks[0] ? sessionPrompts(tasks[0]).length : 1)} agent sessions)`,
  );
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

/** git output (trimmed of nothing: callers want the raw text). Uses the bench identity. */
function gitOut(cwd, args) {
  const r = spawnSync('git', ['-c', 'user.name=rune-bench', '-c', 'user.email=bench@rune.invalid', ...args], {
    cwd,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  return r.status === 0 ? r.stdout : '';
}

/** Code the agent added since `base`: tests, docs, notes (.rune/) and the generator manifest are ignored. */
function codeDiff(work, base) {
  gitOut(work, ['add', '-A']);
  return gitOut(work, [
    'diff',
    '--cached',
    base,
    '--',
    '.',
    ':!.rune',
    ':!docs',
    ':!test',
    ':!*.md',
    ':!*.test.*',
    ':!.gen-manifest.json',
  ]);
}

const sum = (xs) => (xs.every((x) => typeof x === 'number') ? xs.reduce((a, b) => a + b, 0) : null);

async function runOne({ task, arm, rep }) {
  const scratch = mkdtempSync(path.join(tmpdir(), 'rune-bench-run-'));
  const home = path.join(scratch, 'home');
  mkdirSync(home);
  const work = prepareWorkdir(task, { parent: scratch });
  const withNm = arm === 'with+nm';
  const withRune = arm === 'with' || withNm;
  const env = agent.isolatedEnv(home);
  const prompts = sessionPrompts(task);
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
    if (withNm) {
      // A brand-new brain for this run only: nothing from a previous run or from the user's own brain.
      const brainDir = path.join(scratch, 'nm-brain');
      mkdirSync(brainDir);
      Object.assign(env, nmRunEnv(brainDir));
      const r = spawnSync(
        agent.bin(env),
        agent.mcpAdd({ name: MCP_SERVER_NAME, bin: nm.bin, env: nmRunEnv(brainDir) }),
        {
          cwd: work,
          env,
          encoding: 'utf8',
          timeout: 120_000,
          stdio: ['ignore', 'pipe', 'pipe'],
        },
      );
      if (r.status !== 0)
        throw new Error(
          `nmem MCP install failed: ${(r.stderr || r.stdout || '').trim().split('\n').slice(-3).join(' | ')}`,
        );
    }

    const sessions = [];
    const audits = [];
    const added = [];
    let base = gitOut(work, ['rev-parse', 'HEAD']).trim();
    for (const [i, taskPrompt] of prompts.entries()) {
      const auditLog = path.join(scratch, `audit-s${i + 1}.log`);
      writeFileSync(auditLog, '');
      const prompt = `${taskPrompt}\n${PROMPT_SUFFIX}${withNm ? `\n${NM_PROMPT}` : ''}`;
      const promptFile = path.join(scratch, `prompt-s${i + 1}.md`);
      writeFileSync(promptFile, prompt);
      const args = agent.command({ prompt, promptFile, cwd: work, model, maxTurns, withRune, runeDir });
      // Each session is a brand-new agent process (fresh context); only the repo and, in with+nm, the NM brain carry over.
      const res = await runProcess(agent.bin(env), args, {
        cwd: work,
        env: { ...env, VENDOR_AUDIT_LOG: auditLog },
        timeout: timeoutMs,
      });
      const parsed = agent.parse(res.stdout);
      audits.push(parseAuditLog(readFileSync(auditLog, 'utf8')));
      added.push(addedLines(codeDiff(work, base)));
      if (prompts.length > 1) {
        git(work, ['commit', '-qm', `session ${i + 1}`]);
        base = gitOut(work, ['rev-parse', 'HEAD']).trim();
      }
      sessions.push({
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
        ...(parsed
          ? {}
          : {
              error: `unparseable agent output: ${(res.stderr || res.stdout).trim().split('\n').slice(-3).join(' | ').slice(0, 300)}`,
            }),
      });
    }
    const grade = gradeWorkdir(task, work);
    Object.assign(record, {
      exitCode: sessions.at(-1).exitCode,
      timedOut: sessions.some((x) => x.timedOut),
      wallMs: sum(sessions.map((x) => x.wallMs)),
      tokens: sum(sessions.map((x) => x.tokens)),
      inputTokens: sum(sessions.map((x) => x.inputTokens)),
      outputTokens: sum(sessions.map((x) => x.outputTokens)),
      costUsd: sum(sessions.map((x) => x.costUsd)),
      turns: sum(sessions.map((x) => x.turns)),
      stopReason: sessions.at(-1).stopReason,
      parsed: sessions.every((x) => x.parsed),
      correct: grade.ok,
      hiddenPassed: grade.passed,
      hiddenTotal: grade.total,
    });
    if (prompts.length > 1) {
      record.sessions = sessions;
      Object.assign(
        record,
        compareSessions({
          pitfalls: task.pitfalls || [],
          s1: { audit: audits[0], addedLines: added[0] },
          s2: { audit: audits[1], addedLines: added[1] },
        }),
      );
    }
    const bad = sessions.find((x) => x.error);
    if (bad) record.error = bad.error;
  } catch (err) {
    record.error = String(err.message || err).slice(0, 500);
    record.correct = false;
  } finally {
    if (values.keep) record.workDir = work;
    else rmSync(scratch, { recursive: true, force: true });
  }
  return record;
}

const nm = arms.includes('with+nm') ? resolveNm() : null;
const meta = {
  suite: values.suite,
  nm: nm ? { version: nm.version } : undefined,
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
  const rm = r.repeatedMistakes != null ? ` s1Hit=${r.s1Hit} repeated=${r.repeatedMistakes}` : '';
  console.log(
    `[${i + 1}/${plan.length}] ${p.task.id} ${p.arm.padEnd(7)} #${p.rep} ${r.correct ? 'PASS' : 'FAIL'} ${r.hiddenPassed ?? 0}/${r.hiddenTotal ?? 0} tokens=${r.tokens ?? '-'} cost=${cost} time=${Math.round((r.wallMs || 0) / 1000)}s${rm}${r.error ? ` error=${r.error}` : ''}`,
  );
}
console.log(`done → ${outFile}`);
