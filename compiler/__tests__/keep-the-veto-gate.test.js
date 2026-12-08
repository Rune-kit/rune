/**
 * Phase 6 — context-engine 1.4.0 keeps a user prohibition across compact.
 * sentinel 1.1.0 runs the existing 28-rule skill-content-guard when a skill
 * or a hook is added. The 28 rules are not rewritten here.
 */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const context = readFileSync(path.join(ROOT, 'skills/context-engine/SKILL.md'), 'utf-8');
const sentinel = readFileSync(path.join(ROOT, 'skills/sentinel/SKILL.md'), 'utf-8');

function gates(text) {
  return [...text.matchAll(/<HARD-GATE[\s\S]*?<\/HARD-GATE>/g)].map((m) => m[0]);
}

function gateWith(text, sentence) {
  const hit = gates(text).find((gate) => gate.includes(sentence));
  assert.ok(hit, `HARD-GATE missing sentence: ${sentence}`);
  return hit;
}

const PROHIBITION = 'A user prohibition survives compaction.';
const HOOK_GUARD = 'When a skill or a hook is added, run skill-content-guard before it is written or committed.';

test('a user prohibition survives compaction', () => {
  const gate = gateWith(context, PROHIBITION);
  assert.ok(
    gate.includes(
      'Copy each user "do not" into the summary as its own line before the summary replaces the transcript.',
    ),
    'each user do-not must be its own summary line',
  );
  assert.ok(
    gate.includes('A preference, a decision, or the continuation point is not that prohibition.'),
    'a preference must not be relabeled as a prohibition',
  );
  assert.ok(
    gate.includes('Do not invent a prohibition the user did not state.'),
    'a prohibition the user did not state must not be invented',
  );
  assert.ok(
    context.includes(
      '**What survives compaction**: Task description, file paths mentioned, key decisions, plan reference, current phase, and each user prohibition.',
    ),
    'the survive list must name user prohibitions',
  );
  assert.ok(
    context.includes('MUST copy each user prohibition into the compaction summary before it replaces the transcript'),
    'constraint must carry the same gate',
  );
  assert.ok(context.includes('User prohibition dropped by compaction'), 'sharp edge must name the failure');
  assert.ok(!context.includes('version: "1.3.0"'), 'version must leave 1.3.0');
  assert.ok(context.includes('version: "1.4.0"'), 'version must be 1.4.0');
});

test('a skill or a hook loads the existing guard', () => {
  const gate = gateWith(sentinel, HOOK_GUARD);
  assert.ok(
    gate.includes('Load the existing 28 category rules. Do not rewrite them.'),
    'the 28 rules must be loaded and not rewritten',
  );
  assert.ok(
    gate.includes('A hook file (`hooks.json` or a hook script) is in scope. First-match-wins still halts.'),
    'a hook file must be in scope',
  );
  assert.ok(
    sentinel.includes('MUST run skill-content-guard before a skill or a hook file is written or committed'),
    'constraint must carry the same gate',
  );
  assert.ok(
    sentinel.includes('Hook file added without skill-content-guard'),
    'sharp edge must name the hook-file miss',
  );
  assert.ok(!sentinel.includes('version: "1.0.0"'), 'version must leave 1.0.0');
  assert.ok(sentinel.includes('version: "1.1.0"'), 'version must be 1.1.0');
});

test('compaction and sentinel gates that already exist stay', () => {
  for (const line of [
    'Block further tool calls until compaction is acknowledged.',
    'compaction MUST NOT split a `tool_use` from its `tool_result`',
    'session-bridge MUST run before any compaction',
    'MUST emit `context.preview` BEFORE bundle-building begins',
    '**What is lost**: Full file contents read, intermediate reasoning, exact error messages, tool output details.',
  ]) {
    assert.ok(context.includes(line), `removed existing context-engine line: ${line}`);
  }
  for (const line of [
    'If status is BLOCK, output the report and STOP. Do not hand off to commit.',
    'If status is BLOCK, output the report and STOP. The calling skill (cook, preflight, deploy) must halt until all BLOCK findings are fixed and sentinel re-runs.',
    'load all 28 category rules before scanning',
    'First-match-wins',
    'Any match = **BLOCK**. Do not proceed to later steps if BLOCK findings exist',
    'Critical CVE (CVSS >= 9.0) = **BLOCK**',
  ]) {
    assert.ok(sentinel.includes(line), `removed existing sentinel line: ${line}`);
  }
});

test('evals cover the veto and the hook guard', () => {
  const contextEvals = readFileSync(path.join(ROOT, 'skills/context-engine/evals.md'), 'utf-8');
  const sentinelEvals = readFileSync(path.join(ROOT, 'skills/sentinel/evals.md'), 'utf-8');
  for (const id of ['E01', 'E02', 'E03', 'E04']) {
    assert.ok(contextEvals.includes(`## Eval: ${id}`), `context-engine missing ${id}`);
    assert.ok(sentinelEvals.includes(`## Eval: ${id}`), `sentinel missing ${id}`);
  }
  assert.ok(contextEvals.includes('Must NOT'), 'context-engine evals need a Must NOT section');
  assert.ok(sentinelEvals.includes('Must NOT'), 'sentinel evals need a Must NOT section');
  assert.ok(contextEvals.includes('do not push'), 'context-engine evals must keep a stated prohibition');
  assert.ok(contextEvals.includes('preference'), 'context-engine evals must separate a preference');
  assert.ok(sentinelEvals.includes('hooks.json'), 'sentinel evals must cover a hook file');
  assert.ok(sentinelEvals.includes('28'), 'sentinel evals must keep the 28 rules');
});
