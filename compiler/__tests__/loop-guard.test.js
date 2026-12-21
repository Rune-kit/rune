import assert from 'node:assert';
import { existsSync } from 'node:fs';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { evaluateLoop, fingerprint, pruneLoopState, resetLoopState, stableStringify } from '../lib/loop-guard.js';

let dir;
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'rune-loop-guard-'));
});
afterEach(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
});

const call = (sessionID, tool, input) => evaluateLoop({ sessionID, tool, input, stateDir: dir });

describe('stableStringify', () => {
  test('sorts object keys recursively and keeps array order', () => {
    assert.strictEqual(stableStringify({ b: 1, a: [2, { d: 4, c: 3 }] }), '{"a":[2,{"c":3,"d":4}],"b":1}');
  });
  test('handles primitives, null and nested empties', () => {
    assert.strictEqual(stableStringify(null), 'null');
    assert.strictEqual(stableStringify('x'), '"x"');
    assert.strictEqual(stableStringify({}), '{}');
    assert.strictEqual(stableStringify([]), '[]');
  });
});

describe('fingerprint', () => {
  test('is stable across object key order', () => {
    assert.strictEqual(
      fingerprint('Bash', { command: 'ls', timeout: 1 }),
      fingerprint('Bash', { timeout: 1, command: 'ls' }),
    );
  });
  test('differs across tool names and arguments', () => {
    assert.notStrictEqual(fingerprint('Bash', { command: 'ls' }), fingerprint('Read', { command: 'ls' }));
    assert.notStrictEqual(fingerprint('Bash', { command: 'ls' }), fingerprint('Bash', { command: 'pwd' }));
  });
});

describe('evaluateLoop', () => {
  test('counts consecutive identical calls: 3 warns, 5 blocks', () => {
    const levels = Array.from({ length: 5 }, () => call('s1', 'Bash', { command: 'npm test' }).level);
    assert.deepStrictEqual(levels, ['ok', 'ok', 'warn', 'warn', 'block']);
  });

  test('resets the count when the call changes', () => {
    call('s1', 'Bash', { command: 'npm test' });
    call('s1', 'Bash', { command: 'npm test' });
    const changed = call('s1', 'Bash', { command: 'npm run build' });
    assert.strictEqual(changed.level, 'ok');
    assert.strictEqual(changed.count, 1);
    const back = call('s1', 'Bash', { command: 'npm test' });
    assert.strictEqual(back.level, 'ok');
    assert.strictEqual(back.count, 1);
  });

  test('honors custom thresholds', () => {
    const opts = { sessionID: 's1', tool: 'Read', input: { file_path: 'a.md' }, stateDir: dir, warnAt: 1, blockAt: 2 };
    assert.strictEqual(evaluateLoop(opts).level, 'warn');
    assert.strictEqual(evaluateLoop(opts).level, 'block');
  });

  test('isolates sessions', () => {
    call('s1', 'Bash', { command: 'x' });
    call('s1', 'Bash', { command: 'x' });
    const other = call('s2', 'Bash', { command: 'x' });
    assert.strictEqual(other.count, 1);
  });

  test('sanitizes the session id so it cannot escape the state dir', async () => {
    const res = call('../../evil', 'Bash', { command: 'x' });
    assert.strictEqual(res.level, 'ok');
    const names = await readdir(dir);
    assert.ok(names.includes('sess-evil.json'), `expected sess-evil.json, got ${names.join(', ')}`);
    assert.strictEqual(
      existsSync(path.join(dir, '..', 'evil.json')),
      false,
      'nothing may be written above the state dir',
    );
  });

  test('session ids are case-insensitive and share one file', () => {
    call('S1', 'Bash', { command: 'x' });
    const second = call('s1', 'Bash', { command: 'x' });
    assert.strictEqual(second.count, 2);
  });

  test('resetLoopState clears the streak', () => {
    call('s1', 'Bash', { command: 'x' });
    call('s1', 'Bash', { command: 'x' });
    assert.strictEqual(resetLoopState('s1', dir), true);
    assert.strictEqual(call('s1', 'Bash', { command: 'x' }).count, 1);
  });

  test('corrupt state starts fresh instead of throwing', async () => {
    await writeFile(path.join(dir, 'sess-s1.json'), '{not json');
    const res = call('s1', 'Bash', { command: 'x' });
    assert.strictEqual(res.level, 'ok');
    assert.strictEqual(res.count, 1);
  });

  test('state stores only hashes, never the raw arguments', async () => {
    call('s1', 'Bash', { command: 'curl -H "Authorization: Bearer SUPERSECRET"' });
    const raw = await readFile(path.join(dir, 'sess-s1.json'), 'utf8');
    assert.doesNotMatch(raw, /SUPERSECRET/);
    assert.doesNotMatch(raw, /curl/);
  });
});

describe('pruneLoopState', () => {
  test('drops entries older than maxAge and keeps the newest maxEntries', async () => {
    const now = 1_000_000_000_000;
    const entries = {
      old: { count: 1, last: now - 90_000_000 },
      fresh: { count: 1, last: now - 1000 },
    };
    for (let i = 0; i < 5; i++) entries[`k${i}`] = { count: 1, last: now - i * 1000 };
    await writeFile(path.join(dir, 'sess-s1.json'), JSON.stringify({ updatedAt: now, entries }));

    const removed = pruneLoopState(dir, { now, maxAgeMs: 86_400_000, maxEntries: 2 });
    assert.strictEqual(removed, 5); // old + 4 of the 5 k entries

    const state = JSON.parse(await readFile(path.join(dir, 'sess-s1.json'), 'utf8'));
    assert.deepStrictEqual(Object.keys(state.entries).sort(), ['fresh', 'k0']);
  });

  test('is a no-op on an empty dir and never throws on garbage', async () => {
    assert.strictEqual(pruneLoopState(dir), 0);
    await writeFile(path.join(dir, 'x.json'), 'garbage');
    assert.strictEqual(pruneLoopState(dir), 0);
  });

  test('does not rewrite a file when nothing is pruned', async () => {
    const now = Date.now();
    const file = path.join(dir, 'fresh.json');
    await writeFile(file, JSON.stringify({ updatedAt: now, entries: { a: { count: 1, last: now } } }));
    const before = await readFile(file, 'utf8');
    assert.strictEqual(pruneLoopState(dir, { now, maxAgeMs: 86_400_000, maxEntries: 64 }), 0);
    assert.strictEqual(await readFile(file, 'utf8'), before);
  });
});
