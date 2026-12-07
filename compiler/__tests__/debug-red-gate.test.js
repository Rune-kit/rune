/**
 * debug v1.5.0 — no hypothesis text until a command exits non-zero.
 */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const skill = readFileSync(path.join(ROOT, 'skills/debug/SKILL.md'), 'utf-8');

function step3Gate(text) {
  const start = text.indexOf('### Step 3: Form Hypotheses');
  const end = text.indexOf('### Step 4:');
  assert.ok(start !== -1 && end > start, 'Step 3 section missing');
  const section = text.slice(start, end);
  const open = section.indexOf('<HARD-GATE>');
  const close = section.indexOf('</HARD-GATE>');
  assert.ok(open !== -1 && close > open, 'Step 3 HARD-GATE missing');
  return section.slice(open, close);
}

test('Step 3 gate requires a non-zero command before hypothesis text', () => {
  const gate = step3Gate(skill);
  assert.ok(
    gate.includes('No hypothesis text until a command is shown exiting non-zero.'),
    'hypothesis text must wait for a failing command',
  );
  assert.ok(
    gate.includes('A pasted stack trace, an error name, or a catalog match is not that command.'),
    'a stack trace must not stand in for the command',
  );
  assert.ok(
    gate.includes('Do NOT fix the code while producing that exit.'),
    'the repro command must not become a fix',
  );
});

test('stuck-reading rule cannot skip the failing command', () => {
  assert.ok(
    skill.includes('If no command has exited non-zero yet, run the repro.'),
    'the 5-read rule must send the agent to the repro',
  );
  assert.ok(
    skill.includes('MUST show a command exiting non-zero before any hypothesis text'),
    'constraint 2 must carry the same gate',
  );
  assert.ok(!skill.includes('version: "1.4.0"'), 'version must leave 1.4.0');
  assert.ok(skill.includes('version: "1.5.0"'), 'version must be 1.5.0');
});

test('existing debug gates stay', () => {
  for (const line of [
    'Do NOT fix the code. Debug investigates only.',
    'Skip Step 0 only if the existing repro is already one command, deterministic, and runs in < 5s.',
    'references/feedback-loop-ladder.md',
    'Maximum 3 hypothesis cycles.',
    '#region agent-debug',
    'If the SAME bug has been "fixed" 3 times and keeps returning:',
  ]) {
    assert.ok(skill.includes(line), `removed existing gate: ${line}`);
  }
});

test('evals cover the red-before-guess gate', () => {
  const evals = readFileSync(path.join(ROOT, 'skills/debug/evals.md'), 'utf-8');
  for (const id of ['E01', 'E02', 'E03', 'E04']) {
    assert.ok(evals.includes(`## Eval: ${id}`), `missing ${id}`);
  }
  assert.ok(evals.includes('Must NOT'), 'evals need a Must NOT section');
});
