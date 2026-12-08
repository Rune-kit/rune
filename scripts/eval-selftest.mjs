#!/usr/bin/env node
// eval-selftest — grader self-test for the benchmark (no model, runs in CI).
// For every bench/tasks/<id>: the untouched fixture must FAIL its hidden tests
// and fixture + reference solution must PASS them (and the visible tests).
//
//   node scripts/eval-selftest.mjs [--tasks 01,03] [--json]

import { parseArgs } from 'node:util';
import { listTasks, selfTestTask } from './lib/bench-grade.mjs';

const { values } = parseArgs({ options: { tasks: { type: 'string' }, json: { type: 'boolean' } } });
const results = listTasks({ filter: values.tasks }).map(selfTestTask);
if (values.json) {
  console.log(JSON.stringify(results, null, 2));
} else {
  for (const r of results) {
    const line = `${r.ok ? '✓' : '✗'} ${r.id.padEnd(24)} fixture ${r.bare.passed}/${r.bare.total} · solution ${r.solved.passed}/${r.solved.total}`;
    console.log(line);
    for (const p of r.problems) console.log(`    ${p.replace(/\n/g, '\n    ')}`);
  }
  console.log(`\n${results.filter((r) => r.ok).length}/${results.length} tasks graded correctly`);
}
process.exit(results.length > 0 && results.every((r) => r.ok) ? 0 : 1);
