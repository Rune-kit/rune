/**
 * team 1.2.0 — an external CLI runs only after a yes for this task,
 * in a worktree on a named branch. Rune subagents stay the default.
 */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const skill = readFileSync(path.join(ROOT, 'skills/team/SKILL.md'), 'utf-8');

function gates(text) {
  return [...text.matchAll(/<HARD-GATE[\s\S]*?<\/HARD-GATE>/g)].map((m) => m[0]);
}

function gateWith(text, sentence) {
  const hit = gates(text).find((gate) => gate.includes(sentence));
  assert.ok(hit, `HARD-GATE missing sentence: ${sentence}`);
  return hit;
}

const YES = 'An external CLI runs only after a yes for this task.';

test('an external CLI waits for a yes on this task', () => {
  const gate = gateWith(skill, YES);
  assert.ok(
    gate.includes('Discover installed CLIs, show a card, and stop. Rune subagents stay the default.'),
    'the card must come before any handoff',
  );
  assert.ok(
    gate.includes('A yes for one task does not yes the next. Silence is not a yes.'),
    'a yes must be per task',
  );
  assert.ok(
    gate.includes('Start that CLI only in a worktree on a named branch. The current working tree stays untouched.'),
    'the other process must leave the current tree',
  );
  assert.ok(
    skill.includes('references/local-clis.md'),
    'the card procedure must live in the reference',
  );
  assert.ok(
    skill.includes('MUST show the installed-CLI card and wait for a yes before an external CLI starts'),
    'constraint must carry the same gate',
  );
  assert.ok(
    skill.includes('External CLI started on the current working tree'),
    'sharp edge must name the failure',
  );
  const reference = readFileSync(path.join(ROOT, 'skills/team/references/local-clis.md'), 'utf-8');
  assert.ok(reference.includes('Silence is not a yes'), 'the reference must define a yes');
  assert.ok(reference.includes('Do not install a CLI'), 'the reference must not install a CLI');
  assert.ok(!skill.includes('version: "1.1.0"'), 'version must leave 1.1.0');
  assert.ok(skill.includes('version: "1.2.0"'), 'version must be 1.2.0');
});

test('team gates and mesh connections stay', () => {
  for (const line of [
    'MAX 3 PARALLEL AGENTS: Never launch more than 3 Task calls simultaneously.',
    'No merge without conflict resolution complete (Phase 3 clean).',
    'Full integration tests MUST run before reporting success.',
    'LITE MODE (lightweight parallel, no worktrees)',
    'rune:scout',
    'rune:plan',
    'rune:integrity-check',
    'rune:verification',
    'rune:context-engine',
    'isolation: "worktree"',
  ]) {
    assert.ok(skill.includes(line), `removed existing line: ${line}`);
  }
});

test('evals cover the card and the worktree', () => {
  const evals = readFileSync(path.join(ROOT, 'skills/team/evals.md'), 'utf-8');
  for (const id of ['E01', 'E02', 'E03', 'E04']) {
    assert.ok(evals.includes(`## Eval: ${id}`), `missing ${id}`);
  }
  assert.ok(evals.includes('Must NOT'), 'evals need a Must NOT section');
  assert.ok(evals.includes('card'), 'evals must show a card');
  assert.ok(evals.includes('worktree'), 'evals must keep the worktree');
  assert.ok(evals.includes('Silence'), 'evals must reject silence');
});
