#!/usr/bin/env node
// bench-report — render a scripts/bench.mjs results file.
//
//   node scripts/bench-report.mjs bench/results/<file>.json            # print markdown
//   node scripts/bench-report.mjs <file>.json --out bench/results/latest.md
//   node scripts/bench-report.mjs <file>.json --readme                # full runs only
//
// --readme refuses (exit 2) unless every task has ≥3 completed runs in both arms.

import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { ROOT } from './lib/bench-grade.mjs';
import {
  MIN_README_RUNS,
  readmeEligibility,
  renderReadmeBlock,
  renderTable,
  updateReadme,
} from './lib/bench-report.mjs';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { out: { type: 'string' }, readme: { type: 'boolean' }, 'min-runs': { type: 'string' } },
});
if (!positionals[0]) {
  console.error('usage: bench-report.mjs <results.json> [--out file.md] [--readme]');
  process.exit(1);
}
const data = JSON.parse(readFileSync(positionals[0], 'utf8'));
const table = renderTable(data);
if (values.out) writeFileSync(values.out, `${table}\n`);
else console.log(table);

if (values.readme) {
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
