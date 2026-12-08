/**
 * ba v1.3.0 — elicitation stops until the user picks.
 * The Recommended mark is a proposal. The requirements triad is not written
 * from that proposal.
 */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const skill = readFileSync(path.join(ROOT, 'skills/ba/SKILL.md'), 'utf-8');

function step2Gate(text) {
  const start = text.indexOf('### Step 2 — Requirement Elicitation');
  const end = text.indexOf('### Step 2.5');
  assert.ok(start !== -1 && end > start, 'Step 2 section missing');
  const section = text.slice(start, end);
  const open = section.indexOf('<HARD-GATE>');
  const close = section.indexOf('</HARD-GATE>');
  assert.ok(open !== -1 && close > open, 'Step 2 HARD-GATE missing');
  return section.slice(open, close);
}

test('Step 2 gate marks one recommendation and waits for a pick', () => {
  const gate = step2Gate(skill);
  assert.ok(
    gate.includes("A **Recommended** mark is a proposal, not the user's answer."),
    'recommendation must be labeled a proposal',
  );
  assert.ok(
    gate.includes('Do NOT create or update the requirements triad until that pick is in the transcript.'),
    'triad must wait for the user pick',
  );
  assert.ok(gate.includes('One question at a time.'), 'one-at-a-time rule stays on the gate');
});

test('early cache lines that write the file before a pick are gone', () => {
  const banned = [
    'Write each Q→A pair into the Requirements Document verbatim',
    'Cache inferred answers in the requirements doc:',
    'MUST cache each Q→A pair in the Requirements Document and reuse on subsequent BA sessions for the same feature',
  ];
  for (const line of banned) {
    assert.ok(!skill.includes(line), `still writes before a pick: ${line}`);
  }
  assert.ok(
    skill.includes('Hold inferred answers until Step 2 allows the requirements file:'),
    'inferred answers stay in the session until the gate allows the file',
  );
  assert.ok(
    skill.includes(
      'MUST mark exactly one **Recommended** option on every question you ask, and write the requirements triad only after the user picks',
    ),
    'constraint 4 must carry the same gate',
  );
});

test('existing ba gates stay', () => {
  for (const line of [
    'If Bug Fix → skip BA, route to cook/debug directly.',
    'If Refactor → light version (Step 1 + Step 4 only).',
    '### Step 2.0 — Explore-First Pre-Check (HARD-GATE)',
    'NEVER hand off to plan with Ambiguity > 40%.',
    '### Step 4.5 — Functional Requirements (EARS)',
    'ONE AT A TIME',
    'explicit user "go"/"locked" confirmation',
  ]) {
    assert.ok(skill.includes(line), `removed existing gate: ${line}`);
  }
});

test('evals cover the pick gate', () => {
  const evals = readFileSync(path.join(ROOT, 'skills/ba/evals.md'), 'utf-8');
  for (const id of ['E01', 'E02', 'E03', 'E04']) {
    assert.ok(evals.includes(`## Eval: ${id}`), `missing ${id}`);
  }
  assert.ok(evals.includes('Must NOT'), 'evals need a Must NOT section');
});
