/**
 * verification 0.9.0 + preflight 1.3.0 — a repeated finding is done only
 * when a check is shown failing on it.
 */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const verification = readFileSync(path.join(ROOT, 'skills/verification/SKILL.md'), 'utf-8');
const preflight = readFileSync(path.join(ROOT, 'skills/preflight/SKILL.md'), 'utf-8');

function gates(text) {
  return [...text.matchAll(/<HARD-GATE[\s\S]*?<\/HARD-GATE>/g)].map((m) => m[0]);
}

function gateWith(text, sentence) {
  const hit = gates(text).find((gate) => gate.includes(sentence));
  assert.ok(hit, `HARD-GATE missing sentence: ${sentence}`);
  return hit;
}

const DONE = 'A repeated finding is done only when a check is shown failing on it.';

test('verification: a repeated finding waits for a failing check', () => {
  const gate = gateWith(verification, DONE);
  assert.ok(
    gate.includes(
      'Writing `.rune/review-findings.jsonl`, appending a convention, or running `rune verify --reflect` is not that check.',
    ),
    'a jsonl line or --reflect must not count as the check',
  );
  assert.ok(
    gate.includes('Quote `rune verify --lints` exiting non-zero on the offending code'),
    'the failing lints command must be quoted',
  );
  assert.ok(
    gate.includes('Do not call a model on every edit to hunt weeds.'),
    'weed hunting must not become a per-edit model call',
  );
  assert.ok(
    gate.includes('Do not rewrite payment, webhook, or logic-manifest checks.'),
    'payment and logic-manifest checks stay put',
  );
  assert.ok(!verification.includes('version: "0.8.0"'), 'version must leave 0.8.0');
  assert.ok(verification.includes('version: "0.9.0"'), 'version must be 0.9.0');
});

test('preflight: PASS waits for that same failing check', () => {
  const gate = gateWith(preflight, DONE);
  assert.ok(
    gate.includes('PASS is forbidden while a promotable row'),
    'PASS must wait for the failing check',
  );
  assert.ok(gate.includes('A hit on this diff is BLOCK.'), 'a lint hit must block');
  assert.ok(gate.includes('A jsonl line is not a resolution.'), 'logging the finding must not clear it');
  assert.ok(!preflight.includes('version: "1.2.1"'), 'version must leave 1.2.1');
  assert.ok(preflight.includes('version: "1.3.0"'), 'version must be 1.3.0');
});

test('existing verification and preflight gates stay', () => {
  for (const line of [
    'An agent MUST NOT claim "done", "fixed", "passing", or "verified" without showing the actual command output that proves it.',
    'ALL new files must pass Level 1 + Level 2 + Level 3.',
    'Exit 0 without a confirming output artifact or success string = UNVERIFIED.',
    '`rune verify --junk` (and `--integrity` if tests changed) ran; HIGH junk-match findings mean Overall cannot be PASS',
    'Preflight verdict of BLOCK stops the pipeline.',
    'Domain hooks are additive — they add checks, never remove generic ones from Steps 1-4.',
    'Dead interactive at {file}:{line} — element renders but does nothing',
  ]) {
    const haystack = line.startsWith('Preflight') || line.startsWith('Domain') || line.startsWith('Dead')
      ? preflight
      : verification;
    assert.ok(haystack.includes(line), `removed existing gate: ${line}`);
  }
});

test('evals cover the weed-to-check gate', () => {
  for (const skill of ['verification', 'preflight']) {
    const evals = readFileSync(path.join(ROOT, 'skills', skill, 'evals.md'), 'utf-8');
    for (const id of ['E01', 'E02', 'E03', 'E04']) {
      assert.ok(evals.includes(`## Eval: ${id}`), `${skill} missing ${id}`);
    }
    assert.ok(evals.includes('Must NOT'), `${skill} evals need a Must NOT section`);
    assert.ok(evals.includes('rune verify --lints'), `${skill} evals must name the check`);
  }
});
