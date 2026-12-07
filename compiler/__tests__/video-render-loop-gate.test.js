/**
 * video-creator 0.4.0 — a render waits for an accepted still or preview.
 * Narration craft stays. No renderer rule tree is vendored.
 */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const skill = readFileSync(path.join(ROOT, 'skills/video-creator/SKILL.md'), 'utf-8');
const agent = readFileSync(path.join(ROOT, 'agents/video-creator.md'), 'utf-8');

function gates(text) {
  return [...text.matchAll(/<HARD-GATE[\s\S]*?<\/HARD-GATE>/g)].map((m) => m[0]);
}

function gateWith(text, sentence) {
  const hit = gates(text).find((gate) => gate.includes(sentence));
  assert.ok(hit, `HARD-GATE missing sentence: ${sentence}`);
  return hit;
}

const WAIT = 'A render waits for an accepted still or preview.';

test('a render waits for an accepted still or preview', () => {
  const gate = gateWith(skill, WAIT);
  assert.ok(
    gate.includes('Detect `hyperframes`, `remotion`, or `ffmpeg`.'),
    'the loop must detect the three local tools',
  );
  assert.ok(
    gate.includes('If none is installed, stop at the spec and name the install command. Do not invent a video file.'),
    'a missing tool must stop at the spec',
  );
  assert.ok(
    gate.includes('The timeline is the clock. Captions follow the audio. CSS animation is not a video clock.'),
    'captions must follow the audio',
  );
  assert.ok(
    gate.includes('Cloud render stays off unless the user asks.'),
    'cloud render must stay off',
  );
  assert.ok(
    gate.includes('A request whose only ask is the script or the plan stops at the numbered spec.'),
    'a script-only request must not become a render',
  );
  assert.ok(
    gate.includes('Do not copy another renderer\'s rule tree into this repo.'),
    'a renderer rule tree must not be vendored',
  );
  assert.ok(
    skill.includes('MUST name the install command and stop when `hyperframes`, `remotion`, and `ffmpeg` are all missing'),
    'constraint must carry the same gate',
  );
  assert.ok(
    skill.includes('Full render before an accepted still or preview'),
    'sharp edge must name the failure',
  );
  assert.ok(!skill.includes('not actual video files'), 'the plan-only ban must leave');
  assert.ok(
    !skill.includes('Actual recording and editing must be done by a human'),
    'the human-only recording note must leave',
  );
  assert.ok(skill.includes('Bash'), 'a local check needs Bash');
  assert.ok(!skill.includes('version: "0.3.0"'), 'version must leave 0.3.0');
  assert.ok(skill.includes('version: "0.4.0"'), 'version must be 0.4.0');
  assert.ok(!agent.includes('PLANS ONLY'), 'the agent entry must not forbid a render');
});

test('narration craft and the saved plan stay', () => {
  for (const line of [
    'Pain-first opening',
    'NEVER a flat catalogue opener',
    'Measure TTS duration FIRST',
    'Twitter/X: max 140 seconds',
    'marketing/video-plan.md',
    'Closing with "go check it out"',
    'Karaoke captions',
  ]) {
    assert.ok(skill.includes(line), `removed existing line: ${line}`);
  }
});

test('evals cover the render loop', () => {
  const evals = readFileSync(path.join(ROOT, 'skills/video-creator/evals.md'), 'utf-8');
  for (const id of ['E01', 'E02', 'E03', 'E04']) {
    assert.ok(evals.includes(`## Eval: ${id}`), `missing ${id}`);
  }
  assert.ok(evals.includes('Must NOT'), 'evals need a Must NOT section');
  assert.ok(evals.includes('hyperframes'), 'evals must name hyperframes');
  assert.ok(evals.includes('ffmpeg'), 'evals must name ffmpeg');
  assert.ok(evals.includes('install command'), 'evals must cover a missing tool');
  assert.ok(evals.includes('CSS animation'), 'evals must keep the timeline clock');
});
