#!/usr/bin/env node
// bench-report — render a scripts/bench.mjs results file.
//
//   node scripts/bench-report.mjs bench/results/<file>.json            # print markdown
//   node scripts/bench-report.mjs <file>.json --out bench/results/latest.md
//   node scripts/bench-report.mjs <file>.json --readme                # full runs only
//   node scripts/bench-report.mjs memory-<file>.json --estimate 4x3   # project a full memory run (tasks×runs per arm)
//
// --readme refuses (exit 2) unless every task has ≥3 completed runs in both arms.
// Memory-suite files (meta.suite = "memory") render their own table and never touch the README.

import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { ROOT } from './lib/bench-grade.mjs';
import {
  MIN_README_RUNS,
  projectFullRun,
  readmeEligibility,
  renderMemoryTable,
  renderReadmeBlock,
  renderTable,
  updateReadme,
} from './lib/bench-report.mjs';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: 'string' },
    readme: { type: 'boolean' },
    'min-runs': { type: 'string' },
    estimate: { type: 'string' },
  },
});
if (!positionals[0]) {
  console.error('usage: bench-report.mjs <results.json> [--out file.md] [--readme]');
  process.exit(1);
}
const data = JSON.parse(readFileSync(positionals[0], 'utf8'));
const memory = data.meta?.suite === 'memory';
const table = memory ? renderMemoryTable(data) : renderTable(data);
if (values.out) writeFileSync(values.out, `${table}\n`);
else console.log(table);

if (values.estimate) {
  const [tasks, runs] = values.estimate.split(/[x×]/).map(Number);
  if (!(tasks > 0 && runs > 0)) throw new Error('--estimate expects <tasks>x<runs>, e.g. 4x3');
  const p = projectFullRun(data, { tasks, runs });
  console.log(`\nProjected full run (${tasks} tasks × ${runs} runs per arm, from the per-run means above):`);
  for (const a of p.perArm)
    console.log(
      `  ${a.arm}: ${a.costUsd == null ? 'n/a' : `$${a.costUsd.toFixed(2)}`}, ${a.wallMs == null ? 'n/a' : `${(a.wallMs / 3600000).toFixed(1)} h`}`,
    );
  console.log(
    `  total: ${p.costUsd == null ? 'n/a' : `$${p.costUsd.toFixed(2)}`}, ${p.wallMs == null ? 'n/a' : `${(p.wallMs / 3600000).toFixed(1)} h`} (sequential)`,
  );
}

if (values.readme) {
  if (memory) {
    console.error('README not updated — memory-suite results never regenerate the main benchmark block.');
    process.exit(2);
  }
  const minRuns = Math.max(MIN_README_RUNS, Number(values['min-runs']) || 0);
  const elig = readmeEligibility(data, { minRuns });
  if (!elig.ok) {
    console.error(`README not updated — not a full run:\n  ${elig.reasons.join('\n  ')}`);
    process.exit(2);
  }
  const readmePath = path.join(ROOT, 'README.md');
  writeFileSync(readmePath, updateReadme(readFileSync(readmePath, 'utf8'), renderReadmeBlock(data)));
  console.error('README benchmark table updated.');
}
