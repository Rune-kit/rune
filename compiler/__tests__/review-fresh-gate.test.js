/**
 * review v1.6.0 — a fresh subagent reviews the diff.
 */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const skill = readFileSync(path.join(ROOT, 'skills/review/SKILL.md'), 'utf-8');

function freshGate(text) {
  const triggers = text.indexOf('## Triggers');
  assert.ok(triggers !== -1, 'Triggers missing');
  const section = text.slice(0, triggers);
  const open = section.lastIndexOf('<HARD-GATE>');
  const close = section.lastIndexOf('</HARD-GATE>');
  assert.ok(open !== -1 && close > open, 'fresh-reviewer HARD-GATE missing');
  return section.slice(open, close);
}

test('fresh-reviewer gate: the author does not grade the diff', () => {
  const gate = freshGate(skill);
  assert.ok(
    gate.includes('The reviewer is a new subagent that did not write the diff.'),
    'the reviewer must be a new subagent',
  );
  assert.ok(
    gate.includes(
      'The agent that authored the change does not grade its own diff and does not emit the Code Review Report.',
    ),
    'the author must not emit the report',
  );
  assert.ok(
    gate.includes('A user who did not write the diff may run `/rune review` in-process.'),
    'a user reviewing a diff they did not write may stay in-process',
  );
});

test('self-review is not an instruction', () => {
  assert.ok(!skill.includes('self-review'), 'self-review must not remain as an instruction');
  assert.ok(
    skill.includes('complex fix hands the diff to a fresh subagent that did not write it'),
    'fix must hand the diff to a fresh subagent',
  );
  assert.ok(
    skill.includes('a fresh subagent reviews the diff after implementation'),
    'cook must hand the diff to a fresh subagent',
  );
  assert.ok(
    skill.includes('MUST hand a diff this agent wrote to a fresh subagent'),
    'constraint 8 must carry the same gate',
  );
  assert.ok(skill.includes('Author reviews their own diff'), 'sharp edge must name the failure');
  assert.ok(
    skill.includes('The Code Review Report comes from a subagent that did not write the diff'),
    'Done When must name who emits the report',
  );
  assert.ok(!skill.includes('version: "1.5.0"'), 'version must leave 1.5.0');
  assert.strictEqual(skill.split('version: "1.6.0"').length - 1, 2, 'both version copies must be 1.6.0');
});

test('spec lens and existing review gates stay', () => {
  for (const line of [
    'A review that says "LGTM" or "code looks good" without specific file:line references is NOT a review.',
    'Modifying a symbol with 50+ callers + HIGH severity change (logic, types, behavior) → adversarial analysis REQUIRED. Quick review is NOT sufficient for high-blast-radius changes.',
    'SPEC-MISS',
    'SPEC-CREEP',
    'The review report MUST show both stages: spec compliance verdict first, then code quality findings.',
    'offer, never auto-invoke',
    'Recurring findings go in `.rune/review-findings.jsonl` for `rune verify --reflect`.',
  ]) {
    assert.ok(skill.includes(line), `removed existing gate: ${line}`);
  }
});

test('evals cover the fresh-reviewer gate', () => {
  const evals = readFileSync(path.join(ROOT, 'skills/review/evals.md'), 'utf-8');
  for (const id of ['E01', 'E02', 'E03', 'E04']) {
    assert.ok(evals.includes(`## Eval: ${id}`), `missing ${id}`);
  }
  assert.ok(evals.includes('Must NOT'), 'evals need a Must NOT section');
  assert.ok(evals.includes('SPEC-MISS'), 'evals keep the spec labels');
});
