import assert from 'node:assert';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';
import {
  compareManifests,
  createManifest,
  extractManagedBlock,
  formatManifestDiff,
  hashBuffer,
  hashText,
  MANIFEST_VERSION,
  readManifest,
  SEVERITY,
  serializeManifest,
  snapshotConfig,
  snapshotOutput,
  writeManifest,
} from '../lib/build-manifest.js';

async function tempDir(prefix = 'rune-manifest-test-') {
  return mkdtemp(path.join(os.tmpdir(), prefix));
}

describe('hashing', () => {
  test('hashText is stable and prefixed', () => {
    assert.strictEqual(hashText('same'), hashText('same'));
    assert.notStrictEqual(hashText('same'), hashText('same '));
    assert.match(hashText('x'), /^sha256:[a-f0-9]{64}$/);
  });

  test('hashBuffer matches hashText for the same bytes', () => {
    assert.strictEqual(hashBuffer(Buffer.from('abc', 'utf8')), hashText('abc'));
  });

  test('extractManagedBlock returns the adapter and inner content', () => {
    const text = 'user content\n<!-- rune:codex:start -->\n# Rune\nbody\n<!-- rune:codex:end -->\nmore\n';
    const block = extractManagedBlock(text);
    assert.ok(block);
    assert.strictEqual(block.adapter, 'codex');
    assert.strictEqual(block.content, '# Rune\nbody');
  });

  test('extractManagedBlock returns null without markers', () => {
    assert.strictEqual(extractManagedBlock('# plain file'), null);
  });
});

describe('snapshotOutput', () => {
  test('hashes files under outputDir with slash-separated relative keys', async () => {
    const root = await tempDir();
    try {
      const outputDir = path.join(root, '.agents', 'skills', 'rune-alpha');
      await mkdir(outputDir, { recursive: true });
      await writeFile(path.join(outputDir, 'SKILL.md'), 'alpha', 'utf8');
      await writeFile(path.join(root, '.agents', 'skills', 'skill-index.json'), '{}', 'utf8');

      const files = await snapshotOutput({ outputRoot: root, outputDir: '.agents/skills' });
      assert.deepStrictEqual(Object.keys(files), [
        '.agents/skills/rune-alpha/SKILL.md',
        '.agents/skills/skill-index.json',
      ]);
      assert.strictEqual(files['.agents/skills/rune-alpha/SKILL.md'], hashText('alpha'));
      assert.ok(!Object.keys(files).some((k) => k.includes('\\')), 'keys must use forward slashes');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test('ignores OS droppings', async () => {
    const root = await tempDir();
    try {
      await mkdir(path.join(root, 'out'), { recursive: true });
      await writeFile(path.join(root, 'out', 'a.md'), 'a', 'utf8');
      await writeFile(path.join(root, 'out', '.DS_Store'), 'junk', 'utf8');
      const files = await snapshotOutput({ outputRoot: root, outputDir: 'out' });
      assert.deepStrictEqual(Object.keys(files), ['out/a.md']);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test('merges external files and hashes only the managed block', async () => {
    const root = await tempDir();
    try {
      await mkdir(path.join(root, 'out'), { recursive: true });
      await writeFile(path.join(root, 'out', 'peak.json'), '{}', 'utf8');
      await writeFile(
        path.join(root, 'AGENTS.md'),
        'MINE\n<!-- rune:codex:start -->\nblock v1\n<!-- rune:codex:end -->\n',
        'utf8',
      );

      const first = await snapshotOutput({
        outputRoot: root,
        outputDir: 'out',
        externalFiles: [path.join(root, 'AGENTS.md')],
      });
      assert.ok(first['AGENTS.md#rune-block'], 'managed block should be tracked');
      assert.ok(!('AGENTS.md' in first), 'user content around the block must not be hashed');

      // User edits outside the block → hash unchanged.
      await writeFile(
        path.join(root, 'AGENTS.md'),
        'MY EDITED NOTES\n<!-- rune:codex:start -->\nblock v1\n<!-- rune:codex:end -->\n',
        'utf8',
      );
      const second = await snapshotOutput({
        outputRoot: root,
        outputDir: 'out',
        externalFiles: [path.join(root, 'AGENTS.md')],
      });
      assert.strictEqual(second['AGENTS.md#rune-block'], first['AGENTS.md#rune-block']);

      // Compiler-side change inside the block → hash changes.
      await writeFile(
        path.join(root, 'AGENTS.md'),
        'MINE\n<!-- rune:codex:start -->\nblock v2\n<!-- rune:codex:end -->\n',
        'utf8',
      );
      const third = await snapshotOutput({
        outputRoot: root,
        outputDir: 'out',
        externalFiles: [path.join(root, 'AGENTS.md')],
      });
      assert.notStrictEqual(third['AGENTS.md#rune-block'], first['AGENTS.md#rune-block']);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test('pathBase rewrites keys for out-of-tree builds', async () => {
    const project = await tempDir();
    try {
      const outputRoot = path.join(project, 'dist');
      await mkdir(path.join(outputRoot, 'out'), { recursive: true });
      await writeFile(path.join(outputRoot, 'out', 'a.md'), 'a', 'utf8');
      const files = await snapshotOutput({ outputRoot, outputDir: 'out', pathBase: project });
      assert.deepStrictEqual(Object.keys(files), ['dist/out/a.md']);
    } finally {
      await rm(project, { recursive: true, force: true });
    }
  });
});

describe('snapshotConfig', () => {
  test('keeps output-affecting keys and drops machine paths', () => {
    const snapshot = snapshotConfig({
      $schema: 'https://example/schema.json',
      version: 1,
      platform: 'codex',
      source: '@rune-kit/rune',
      skills: { disabled: ['b', 'a'] },
      extensions: { enabled: ['ui'] },
      output: { index: true, manifest: true },
      tiers: { pro: 'C:\\Users\\me\\Pro\\extensions' },
    });
    assert.deepStrictEqual(snapshot, {
      platform: 'codex',
      source: '@rune-kit/rune',
      skills: { disabled: ['b', 'a'] },
      extensions: { enabled: ['ui'] },
      output: { index: true },
    });
    assert.ok(!JSON.stringify(snapshot).includes('Users'), 'must not leak absolute paths');
  });
});

describe('manifest round-trip', () => {
  const adapter = { name: 'codex', outputDir: '.agents/skills' };

  test('createManifest records platform, counts, files and no timestamp', async () => {
    const root = await tempDir();
    try {
      await mkdir(path.join(root, 'skills'), { recursive: true });
      await writeFile(path.join(root, 'package.json'), JSON.stringify({ name: 'rune', version: '9.9.9' }), 'utf8');
      await mkdir(path.join(root, '.agents', 'skills', 'rune-a'), { recursive: true });
      await writeFile(path.join(root, '.agents', 'skills', 'rune-a', 'SKILL.md'), 'a', 'utf8');

      const manifest = await createManifest({
        runeRoot: root,
        outputRoot: root,
        adapter,
        stats: { skillCount: 1, packCount: 0, templateCount: 0, injectionsApplied: 0 },
        config: { platform: 'codex', skills: { disabled: [] }, extensions: { enabled: null } },
        tiers: { pro: { version: '0.2.0' } },
        externalFiles: [],
      });

      assert.strictEqual(manifest.manifestVersion, MANIFEST_VERSION);
      assert.strictEqual(manifest.rune.version, '9.9.9');
      assert.strictEqual(manifest.build.platform, 'codex');
      assert.deepStrictEqual(manifest.build.tiers, { pro: '0.2.0', business: null });
      assert.deepStrictEqual(Object.keys(manifest.files), ['.agents/skills/rune-a/SKILL.md']);
      assert.ok(!JSON.stringify(manifest).match(/\d{4}-\d{2}-\d{2}T/), 'manifest must be timestamp-free');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test('serialize is stable regardless of insertion order', () => {
    const a = { manifestVersion: 1, files: { b: '2', a: '1' } };
    const b = { manifestVersion: 1, files: { a: '1', b: '2' } };
    assert.strictEqual(serializeManifest(a), serializeManifest(b));
    assert.ok(serializeManifest(a).endsWith('\n'));
  });

  test('writeManifest + readManifest round-trip', async () => {
    const root = await tempDir();
    try {
      const file = path.join(root, 'sub', 'rune-manifest.json');
      const manifest = { manifestVersion: 1, rune: { version: '1.0.0' }, files: { 'a.md': 'sha256:00' } };
      await writeManifest(file, manifest);
      assert.deepStrictEqual(await readManifest(file), manifest);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test('readManifest rejects missing, invalid and future manifests', async () => {
    const root = await tempDir();
    try {
      await assert.rejects(readManifest(path.join(root, 'nope.json')), /not found/);

      const bad = path.join(root, 'bad.json');
      await writeFile(bad, 'not json', 'utf8');
      await assert.rejects(readManifest(bad), /valid JSON/);

      const future = path.join(root, 'future.json');
      await writeFile(future, JSON.stringify({ manifestVersion: 99, files: {} }), 'utf8');
      await assert.rejects(readManifest(future), /newer than this Rune/);

      const noFiles = path.join(root, 'nofiles.json');
      await writeFile(noFiles, JSON.stringify({ manifestVersion: 1 }), 'utf8');
      await assert.rejects(readManifest(noFiles), /missing its file hashes/);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

describe('compareManifests', () => {
  const base = {
    manifestVersion: 1,
    rune: { version: '2.35.0' },
    runtime: { node: 'v24.0.0', platform: 'win32', arch: 'x64' },
    build: {
      platform: 'codex',
      tiers: { pro: null, business: null },
      config: { platform: 'codex' },
    },
    files: { 'a.md': 'sha256:aa' },
  };

  test('identical manifests are healthy', () => {
    const result = compareManifests(structuredClone(base), structuredClone(base));
    assert.strictEqual(result.healthy, true);
    assert.strictEqual(result.blocking, false);
    assert.strictEqual(result.diffs.length, 0);
  });

  test('Rune version drift is critical and blocking', () => {
    const actual = structuredClone(base);
    actual.rune.version = '2.36.0';
    const result = compareManifests(actual, base);
    assert.strictEqual(result.blocking, true);
    assert.strictEqual(result.severity, SEVERITY.CRITICAL);
    assert.strictEqual(result.diffs[0].kind, 'rune-version');
  });

  test('changed file is high, missing is medium, extra is low', () => {
    const actual = structuredClone(base);
    actual.files = { 'a.md': 'sha256:bb', 'b.md': 'sha256:cc' };
    const result = compareManifests(actual, base);
    const kinds = result.diffs.map((d) => d.kind).sort();
    assert.deepStrictEqual(kinds, ['changed', 'extra']);
    assert.strictEqual(result.diffs.find((d) => d.kind === 'changed').severity, SEVERITY.HIGH);

    const missing = structuredClone(base);
    missing.files = {};
    const missingResult = compareManifests(missing, base);
    assert.strictEqual(missingResult.diffs[0].kind, 'missing');
    assert.strictEqual(missingResult.diffs[0].severity, SEVERITY.MEDIUM);
    assert.strictEqual(missingResult.blocking, true);
  });

  test('runtime differences are low and not blocking', () => {
    const actual = structuredClone(base);
    actual.runtime.node = 'v22.0.0';
    actual.runtime.platform = 'linux';
    const result = compareManifests(actual, base);
    assert.strictEqual(result.blocking, false);
    assert.strictEqual(result.healthy, false);
    assert.strictEqual(result.severity, SEVERITY.LOW);
  });

  test('tier version drift is high and blocking', () => {
    const actual = structuredClone(base);
    actual.build.tiers.pro = '0.3.0';
    const result = compareManifests(actual, base);
    assert.strictEqual(result.blocking, true);
    assert.strictEqual(result.diffs[0].kind, 'tier-version');
    assert.strictEqual(result.diffs[0].tier, 'pro');
  });

  test('config snapshot drift is high', () => {
    const actual = structuredClone(base);
    actual.build.config = { platform: 'codex', skills: { disabled: ['cook'] } };
    const result = compareManifests(actual, base);
    assert.strictEqual(result.diffs[0].kind, 'config');
    assert.strictEqual(result.severity, SEVERITY.HIGH);
  });
});

describe('formatManifestDiff', () => {
  test('reports a clean match', () => {
    const report = formatManifestDiff({ healthy: true, diffs: [] }, { checked: 12 });
    assert.match(report, /✓ Manifest match/);
    assert.match(report, /12 file/);
  });

  test('lists drifted entries with severity labels', () => {
    const result = compareManifests(
      {
        ...{ rune: { version: '2.36.0' }, runtime: {}, build: { platform: 'codex', tiers: {}, config: {} }, files: {} },
      },
      {
        rune: { version: '2.35.0' },
        runtime: {},
        build: { platform: 'codex', tiers: {}, config: {} },
        files: { 'a.md': 'sha256:aa' },
      },
    );
    const report = formatManifestDiff(result, { manifestPath: 'rune-manifest.json' });
    assert.match(report, /Manifest drift/);
    assert.match(report, /\[critical\]/);
    assert.match(report, /\[medium\]/);
    assert.match(report, /a\.md/);
  });
});
