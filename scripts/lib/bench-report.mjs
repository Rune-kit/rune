// bench-report — aggregate scripts/bench.mjs results and render the README table.
// The README table is only ever regenerated from a FULL run: every task, both
// arms, at least MIN_README_RUNS completed runs each. Smoke runs render to a
// separate markdown file and are never allowed to touch the README.

export const MIN_README_RUNS = 3;
export const README_START = '<!-- bench:start -->';
export const README_END = '<!-- bench:end -->';

const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const vals = (rows, k) => rows.map((r) => r[k]).filter((v) => typeof v === 'number' && Number.isFinite(v));

/** A run "completed" when the agent produced parseable output (pass or fail). */
export const completed = (r) => r.parsed === true && !r.error;

export function aggregate(results) {
  const byTask = new Map();
  for (const r of results) {
    if (!byTask.has(r.task)) byTask.set(r.task, { task: r.task, difficulty: r.difficulty, arms: {} });
    const t = byTask.get(r.task);
    (t.arms[r.arm] ||= []).push(r);
  }
  return [...byTask.values()]
    .sort((a, b) => a.task.localeCompare(b.task))
    .map((t) => {
      const arms = {};
      for (const [arm, rows] of Object.entries(t.arms)) {
        const done = rows.filter(completed);
        arms[arm] = {
          runs: rows.length,
          completed: done.length,
          correct: rows.filter((r) => r.correct).length,
          tokens: mean(vals(done, 'tokens')),
          costUsd: mean(vals(done, 'costUsd')),
          wallMs: mean(vals(done, 'wallMs')),
          turns: mean(vals(done, 'turns')),
          hiddenPassRate: mean(rows.filter((r) => r.hiddenTotal > 0).map((r) => r.hiddenPassed / r.hiddenTotal)),
        };
      }
      return { task: t.task, difficulty: t.difficulty, arms };
    });
}

/** Relative change with→without, e.g. -0.16 for 16% less. */
export function delta(without, withRune) {
  if (without == null || withRune == null || without === 0) return null;
  return (withRune - without) / without;
}

const pct = (d) => (d == null ? 'n/a' : `${d > 0 ? '+' : d < 0 ? '−' : ''}${Math.abs(Math.round(d * 100))}%`);
const frac = (a) => (a ? `${a.correct}/${a.runs}` : '—');

export function summarize(agg) {
  const rows = agg.filter((t) => t.arms.without && t.arms.with);
  const d = (k) => mean(rows.map((t) => delta(t.arms.without[k], t.arms.with[k])).filter((x) => x != null));
  const sum = (arm, k) => rows.reduce((a, t) => a + (t.arms[arm]?.[k] ?? 0), 0);
  return {
    tasks: rows.length,
    tokens: d('tokens'),
    costUsd: d('costUsd'),
    wallMs: d('wallMs'),
    correctWithout: sum('without', 'correct'),
    correctWith: sum('with', 'correct'),
    runsWithout: sum('without', 'runs'),
    runsWith: sum('with', 'runs'),
  };
}

/** Can these results regenerate the README? Returns { ok, reasons[] }. */
export function readmeEligibility(data, { minRuns = MIN_README_RUNS, expectedTasks } = {}) {
  const reasons = [];
  const agg = aggregate(data.results || []);
  const want = expectedTasks || data.meta?.tasks || [];
  for (const id of want) {
    const t = agg.find((x) => x.task === id);
    for (const arm of ['without', 'with']) {
      const n = t?.arms[arm]?.completed ?? 0;
      if (n < minRuns) reasons.push(`${id} ${arm}: ${n}/${minRuns} completed runs`);
    }
  }
  if (want.length === 0) reasons.push('no tasks in results');
  return { ok: reasons.length === 0, reasons };
}

export function renderTable(data) {
  const agg = aggregate(data.results || []);
  const s = summarize(agg);
  const m = data.meta || {};
  const lines = [];
  lines.push(`| # | Task | Diff | Tokens | Cost | Time | Correct (without → with) |`);
  lines.push(`|---|------|------|--------|------|------|---------|`);
  for (const [i, t] of agg.entries()) {
    const w = t.arms.without;
    const r = t.arms.with;
    lines.push(
      `| ${i + 1} | ${t.task.replace(/^\d+-/, '')} | ${t.difficulty || ''} | ${pct(delta(w?.tokens, r?.tokens))} | ${pct(delta(w?.costUsd, r?.costUsd))} | ${pct(delta(w?.wallMs, r?.wallMs))} | ${frac(w)} → ${frac(r)} |`,
    );
  }
  lines.push(
    `| | **Average** | | **${pct(s.tokens)}** | **${pct(s.costUsd)}** | **${pct(s.wallMs)}** | **${s.correctWithout}/${s.runsWithout} → ${s.correctWith}/${s.runsWith}** |`,
  );
  lines.push('');
  lines.push(
    `_Method: \`node scripts/bench.mjs\` — ${m.agentVersion || m.agent || '?'} headless${m.model ? ` (\`${m.model}\`)` : ''}, ${m.runs || '?'} runs per task per arm, arms interleaved, each run in a fresh temp copy of the fixture with an isolated agent home (no user plugins). "with" adds Rune ${m.rune?.version || ''}${m.rune?.commit ? ` (${m.rune.commit.slice(0, 7)})` : ''}. Correct = all hidden tests pass (the agent never sees them). Deltas compare per-task means of completed runs. Run on ${(m.startedAt || '').slice(0, 10)}._`,
  );
  return lines.join('\n');
}

/** Replace the README block between the bench markers. Throws if markers are missing. */
export function updateReadme(readme, tableMd) {
  const a = readme.indexOf(README_START);
  const b = readme.indexOf(README_END);
  if (a < 0 || b < a) throw new Error(`README has no ${README_START} … ${README_END} block`);
  return `${readme.slice(0, a + README_START.length)}\n${tableMd}\n${readme.slice(b)}`;
}

/** README block: headline (two biggest token savings + average) and the full table in <details>. */
export function renderReadmeBlock(data) {
  const agg = aggregate(data.results || []).filter((t) => t.arms.without && t.arms.with);
  const s = summarize(agg);
  const m = data.meta || {};
  const ranked = agg
    .map((t) => ({ t, d: delta(t.arms.without.tokens, t.arms.with.tokens) }))
    .filter((x) => x.d != null)
    .sort((a, b) => a.d - b.d)
    .slice(0, 2);
  const lines = [
    `| Measured on ${m.agent || '?'} (${agg.length} tasks × ${m.runs || '?'} runs, hidden tests) | Tokens | Cost | Time | Correct |`,
    '|---|---|---|---|---|',
  ];
  for (const { t } of ranked) {
    const w = t.arms.without;
    const r = t.arms.with;
    lines.push(
      `| ${t.task.replace(/^\d+-/, '')} | ${pct(delta(w.tokens, r.tokens))} | ${pct(delta(w.costUsd, r.costUsd))} | ${pct(delta(w.wallMs, r.wallMs))} | ${frac(w)} → ${frac(r)} |`,
    );
  }
  lines.push(
    `| Average across all ${agg.length} tasks | ${pct(s.tokens)} | ${pct(s.costUsd)} | ${pct(s.wallMs)} | ${s.correctWithout}/${s.runsWithout} → ${s.correctWith}/${s.runsWith} |`,
  );
  lines.push('', '<details>', '<summary>Full breakdown and method</summary>', '', renderTable(data), '', '</details>');
  return lines.join('\n');
}

// ---------------------------------------------------------------------------------------------
// Memory suite (bench/memory, `bench.mjs --suite memory`): without / with (Rune) / with+nm.
// Never feeds the README block — that stays the single-session table until a full memory run is
// reviewed and published by hand.
// ---------------------------------------------------------------------------------------------

export const MEMORY_ARMS = ['without', 'with', 'with+nm'];

const arm = (rows) => {
  const done = rows.filter(completed);
  const s1 = rows.filter((r) => r.s1Hit === true);
  return {
    runs: rows.length,
    completed: done.length,
    correct: rows.filter((r) => r.correct).length,
    hiddenPassRate: mean(rows.filter((r) => r.hiddenTotal > 0).map((r) => r.hiddenPassed / r.hiddenTotal)),
    tokens: mean(vals(done, 'tokens')),
    costUsd: mean(vals(done, 'costUsd')),
    wallMs: mean(vals(done, 'wallMs')),
    s1HitRuns: s1.length,
    // the headline number: pitfalls hit in session 1 that session 2 stepped into again
    repeated: s1.length ? mean(s1.map((r) => r.repeatedMistakes || 0)) : null,
    repeatedTotal: s1.reduce((a, r) => a + (r.repeatedMistakes || 0), 0),
    newMistakes: mean(rows.map((r) => r.newMistakes || 0)),
  };
};

/** Per-arm totals and per-task × arm breakdown for a memory results file. */
export function aggregateMemory(results) {
  const rows = results.filter((r) => r.rep != null);
  const arms = [...new Set(rows.map((r) => r.arm))].sort((a, b) => MEMORY_ARMS.indexOf(a) - MEMORY_ARMS.indexOf(b));
  const tasks = [...new Set(rows.map((r) => r.task))].sort();
  return {
    arms,
    tasks,
    byArm: Object.fromEntries(arms.map((a) => [a, arm(rows.filter((r) => r.arm === a))])),
    byTask: Object.fromEntries(
      tasks.map((t) => [
        t,
        Object.fromEntries(arms.map((a) => [a, arm(rows.filter((r) => r.task === t && r.arm === a))])),
      ]),
    ),
  };
}

const pctOf = (x) => (x == null ? 'n/a' : `${Math.round(x * 100)}%`);
const usd = (x) => (x == null ? 'n/a' : `$${x.toFixed(2)}`);
const mins = (ms) => (ms == null ? 'n/a' : `${(ms / 60000).toFixed(1)} min`);
const num = (x, d = 0) => (x == null ? 'n/a' : x.toLocaleString('en-US', { maximumFractionDigits: d }));

/** Smoke = fewer than MIN_README_RUNS completed runs in any task × arm cell. Smoke output is labelled as such. */
export function memoryIsSmoke(agg) {
  return agg.tasks.some((t) => agg.arms.some((a) => (agg.byTask[t][a].completed ?? 0) < MIN_README_RUNS));
}

export function renderMemoryTable(data) {
  const agg = aggregateMemory(data.results || []);
  const m = data.meta || {};
  const smoke = memoryIsSmoke(agg);
  const lines = [];
  if (smoke)
    lines.push(
      '> **SMOKE RUN — not a result.** Fewer than 3 completed runs per task per arm; this only shows the harness works end to end.',
      '',
    );
  lines.push(
    '| Arm | Runs | Correct | Hidden-test pass rate | Tokens / run | Cost / run | Time / run | Runs where session 1 hit a pitfall | Repeated mistakes in session 2 (per such run) |',
    '|---|---|---|---|---|---|---|---|---|',
  );
  for (const a of agg.arms) {
    const x = agg.byArm[a];
    lines.push(
      `| ${a} | ${x.runs} | ${x.correct}/${x.runs} | ${pctOf(x.hiddenPassRate)} | ${num(x.tokens)} | ${usd(x.costUsd)} | ${mins(x.wallMs)} | ${x.s1HitRuns}/${x.runs} | ${x.repeated == null ? 'n/a' : x.repeated.toFixed(2)} (${x.repeatedTotal} total) |`,
    );
  }
  lines.push(
    '',
    '| Task | Arm | Correct | Hidden pass | Tokens | Cost | Time | S1 hit | Repeated |',
    '|---|---|---|---|---|---|---|---|---|',
  );
  for (const t of agg.tasks)
    for (const a of agg.arms) {
      const x = agg.byTask[t][a];
      lines.push(
        `| ${t.replace(/^m\d+-/, '')} | ${a} | ${x.correct}/${x.runs} | ${pctOf(x.hiddenPassRate)} | ${num(x.tokens)} | ${usd(x.costUsd)} | ${mins(x.wallMs)} | ${x.s1HitRuns}/${x.runs} | ${x.repeated == null ? 'n/a' : x.repeated.toFixed(2)} |`,
      );
    }
  lines.push(
    '',
    `_Method: \`node scripts/bench.mjs --suite memory\` — ${m.agentVersion || m.agent || '?'} headless${m.model ? ` (\`${m.model}\`)` : ''}, ${m.runs || '?'} run(s) per task per arm. Each run is two fresh agent sessions in the same repo; hidden tests grade the final state. "with" adds Rune ${m.rune?.version || ''}${m.rune?.commit ? ` (${m.rune.commit.slice(0, 7)})` : ''}; "with+nm" adds a fresh isolated Neural Memory brain${m.nm?.version ? ` (${m.nm.version})` : ''} per run. A repeated mistake is a pitfall hit in both sessions: vendor audit log or diff pattern, see bench/README.md. Run on ${(m.startedAt || '').slice(0, 10)}._`,
  );
  return lines.join('\n');
}

/**
 * Project the cost and wall time of a bigger run from the per-run means of this one.
 * `tasks` and `runs` describe the target run; `arms` defaults to the arms present.
 */
export function projectFullRun(data, { tasks, runs, arms }) {
  const agg = aggregateMemory(data.results || []);
  const use = arms || agg.arms;
  const per = use.map((a) => ({
    arm: a,
    costUsd: agg.byArm[a]?.costUsd ?? null,
    wallMs: agg.byArm[a]?.wallMs ?? null,
  }));
  const n = tasks * runs;
  const total = (k) => (per.every((p) => p[k] != null) ? per.reduce((acc, p) => acc + p[k] * n, 0) : null);
  return {
    runsPerArm: n,
    perArm: per.map((p) => ({
      ...p,
      costUsd: p.costUsd == null ? null : p.costUsd * n,
      wallMs: p.wallMs == null ? null : p.wallMs * n,
    })),
    costUsd: total('costUsd'),
    wallMs: total('wallMs'),
  };
}
