import assert from 'node:assert';
import { mkdir, mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { hostConfigPath, mergeMcpEntry, removeMcpEntry, runeEntry, writeConfigAtomic } from '../lib/mcp-connect.js';

const URL_ = 'http://127.0.0.1:8787/mcp';
let dir;
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'rune-mcp-connect-'));
});
afterEach(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
});

describe('runeEntry', () => {
  test('opencode uses the env placeholder, never a literal key', () => {
    const entry = runeEntry('opencode', URL_);
    assert.strictEqual(entry.type, 'remote');
    assert.strictEqual(entry.url, URL_);
    assert.strictEqual(entry.oauth, false);
    assert.strictEqual(entry.headers.Authorization, 'Bearer {env:RUNE_KEY}');
    assert.doesNotMatch(JSON.stringify(entry), /rune_sk_/);
  });

  test('cursor uses its env expansion syntax', () => {
    // biome-ignore lint/suspicious/noTemplateCurlyInString: Cursor expands ${env:…} itself
    assert.strictEqual(runeEntry('cursor', URL_).headers.Authorization, 'Bearer ${env:RUNE_KEY}');
  });

  test('unknown host throws', () => {
    assert.throws(() => runeEntry('claude', URL_), /Writable/);
  });
});

describe('hostConfigPath', () => {
  test('project and global paths per host', () => {
    const opts = { projectRoot: path.join('P', 'proj'), home: 'H' };
    assert.strictEqual(hostConfigPath('opencode', opts), path.join('P', 'proj', '.opencode', 'opencode.json'));
    assert.strictEqual(
      hostConfigPath('opencode', { ...opts, global: true }),
      path.join('H', '.config', 'opencode', 'opencode.json'),
    );
    assert.strictEqual(hostConfigPath('cursor', opts), path.join('P', 'proj', '.cursor', 'mcp.json'));
    assert.strictEqual(hostConfigPath('cursor', { ...opts, global: true }), path.join('H', '.cursor', 'mcp.json'));
    assert.throws(() => hostConfigPath('claude', opts), /Writable/);
  });
});

describe('mergeMcpEntry / removeMcpEntry', () => {
  test('preserves every other key and server, without mutating the input', () => {
    const existing = { theme: 'dark', mcp: { servers: { companion: { type: 'local' } }, other: 1 } };
    const { config, changed } = mergeMcpEntry(existing, 'opencode', runeEntry('opencode', URL_));
    assert.strictEqual(changed, true);
    assert.deepStrictEqual(config.mcp.servers.companion, { type: 'local' });
    assert.deepStrictEqual(config.mcp.servers.rune, runeEntry('opencode', URL_));
    assert.strictEqual(config.theme, 'dark');
    assert.strictEqual(config.mcp.other, 1);
    assert.strictEqual(existing.mcp.servers.rune, undefined);
  });

  test('is idempotent', () => {
    const once = mergeMcpEntry({}, 'opencode', runeEntry('opencode', URL_));
    const twice = mergeMcpEntry(once.config, 'opencode', runeEntry('opencode', URL_));
    assert.strictEqual(twice.changed, false);
    assert.deepStrictEqual(twice.config, once.config);
  });

  test('remove deletes only the rune entry', () => {
    const config = { mcp: { servers: { rune: {}, keep: {} } } };
    const { config: next, changed } = removeMcpEntry(config, 'opencode');
    assert.strictEqual(changed, true);
    assert.deepStrictEqual(next.mcp.servers, { keep: {} });
  });

  test('remove on a clean config changes nothing', () => {
    const res = removeMcpEntry({}, 'opencode');
    assert.strictEqual(res.changed, false);
    assert.deepStrictEqual(res.config, {});
  });

  test('rejects a non-object config instead of silently dropping the entry', () => {
    assert.throws(() => mergeMcpEntry([], 'opencode', runeEntry('opencode', URL_)), /JSON object/);
  });
});

describe('writeConfigAtomic', () => {
  test('writes valid JSON and leaves no temp file', async () => {
    const file = path.join(dir, 'nested', 'opencode.json');
    writeConfigAtomic(file, { mcp: { servers: {} } });
    assert.deepStrictEqual(JSON.parse(await readFile(file, 'utf8')), { mcp: { servers: {} } });
    assert.deepStrictEqual(
      (await readdir(path.dirname(file))).filter((f) => f.endsWith('.tmp')),
      [],
    );
  });

  test('cleans up the temp file and keeps the original when the rename fails', async () => {
    const file = path.join(dir, 'blocked.json');
    await mkdir(file); // a directory with the target name makes rename fail
    assert.throws(() => writeConfigAtomic(file, { a: 1 }));
    assert.deepStrictEqual(
      (await readdir(dir)).filter((f) => f.endsWith('.tmp')),
      [],
    );
  });
});
