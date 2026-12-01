/**
 * Reproducibility checks — `doctor --against` and `build --reproduce`.
 *
 * Uses the frozen golden fixture as the source tree so the test does not depend
 * on the real 67-skill mesh (which changes constantly) or on any user config.
 */

import assert from 'node:assert';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { getAdapter } from '../adapters/index.js';
import { buildAll } from '../emitter.js';
import { createManifest, readManifest, writeManifest } from '../lib/build-manifest.js';
import { reproduceBuild, verifyOutputAgainstManifest } from '../lib/reproduce.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const RUNE_ROOT = path.join(HERE, 'fixtures', 'golden');

const CONFIG = {
  platform: 'codex',
  source: '@rune-kit/rune',
  skills: { disabled: [] },
  extensions: { enabled: null },
  output: { index: true, manifest: true },
};

async function buildFixtureManifest() {
  const outputRoot = await mkdtemp(path.join(os.tmpdir(), 'rune-reproduce-test-'));
  const adapter = getAdapter('codex');
  const stats = await buildAll({ runeRoot: RUNE_ROOT, outputRoot, adapter });

  const manifest = await createManifest({
    runeRoot: RUNE_ROOT,
    outputRoot,
    adapter,
    stats,
    config: CONFIG,
    tiers: {},
    externalFiles: stats.externalFiles ?? [],
  });

  const manifestPath = path.join(outputRoot, 'rune-manifest.json');
  await writeManifest(manifestPath, manifest);
  return { outputRoot, adapter, manifestPath, manifest };
}

describe('verifyOutputAgainstManifest', () => {
  test('a fresh output matches its manifest', async () => {
    const { outputRoot, adapter, manifestPath, manifest } = await buildFixtureManifest();
    try {
      assert.ok(Object.keys(manifest.files).length > 0);
      const { code, report, result } = await verifyOutputAgainstManifest({
        outputRoot,
        adapter,
        manifestPath,
        config: CONFIG,
      });
      assert.strictEqual(code, 0);
      assert.strictEqual(result.healthy, true);
      assert.match(report, /Manifest match/);
    } finally {
      await rm(outputRoot, { recursive: true, force: true });
    }
  });

  test('a tampered file is reported as blocking drift', async () => {
    const { outputRoot, adapter, manifestPath } = await buildFixtureManifest();
    try {
      await writeFile(path.join(outputRoot, '.agents', 'skills', 'rune-alpha', 'SKILL.md'), 'tampered\n', 'utf8');
      const { code, report, result } = await verifyOutputAgainstManifest({
        outputRoot,
        adapter,
        manifestPath,
        config: CONFIG,
      });
      assert.strictEqual(code, 1);
      assert.strictEqual(result.blocking, true);
      assert.match(report, /\[high\]/);
      assert.match(report, /rune-alpha\/SKILL\.md/);
    } finally {
      await rm(outputRoot, { recursive: true, force: true });
    }
  });

  test('a changed config snapshot is reported without touching files', async () => {
    const { outputRoot, adapter, manifestPath } = await buildFixtureManifest();
    try {
      const { code, report } = await verifyOutputAgainstManifest({
        outputRoot,
        adapter,
        manifestPath,
        config: { ...CONFIG, skills: { disabled: ['cook'] } },
      });
      assert.strictEqual(code, 1);
      assert.match(report, /config differs/);
    } finally {
      await rm(outputRoot, { recursive: true, force: true });
    }
  });

  test('a manifest for another platform is rejected', async () => {
    const { outputRoot, manifestPath } = await buildFixtureManifest();
    try {
      const { code, report } = await verifyOutputAgainstManifest({
        outputRoot,
        adapter: getAdapter('cursor'),
        manifestPath,
      });
      assert.strictEqual(code, 2);
      assert.match(report, /built for "codex"/);
    } finally {
      await rm(outputRoot, { recursive: true, force: true });
    }
  });

  test('a missing manifest is an error, not a crash', async () => {
    const { outputRoot, adapter } = await buildFixtureManifest();
    try {
      const { code, report } = await verifyOutputAgainstManifest({
        outputRoot,
        adapter,
        manifestPath: path.join(outputRoot, 'nope.json'),
      });
      assert.strictEqual(code, 2);
      assert.match(report, /manifest not found/);
    } finally {
      await rm(outputRoot, { recursive: true, force: true });
    }
  });
});

describe('reproduceBuild', () => {
  test('rebuilding from the manifest reproduces every hash', async () => {
    const { outputRoot, manifestPath } = await buildFixtureManifest();
    try {
      const { code, report } = await reproduceBuild({
        runeRoot: RUNE_ROOT,
        manifestPath,
        getAdapter,
      });
      assert.strictEqual(code, 0);
      assert.match(report, /Manifest match/);
    } finally {
      await rm(outputRoot, { recursive: true, force: true });
    }
  });

  test('a manifest built with a different Rune version fails with critical drift', async () => {
    const { outputRoot, manifestPath, manifest } = await buildFixtureManifest();
    try {
      manifest.rune.version = '0.0.1';
      manifest.files = { 'ghost.md': 'sha256:00' };
      await writeManifest(manifestPath, manifest);
      const { code, report } = await reproduceBuild({ runeRoot: RUNE_ROOT, manifestPath, getAdapter });
      assert.strictEqual(code, 1);
      assert.match(report, /\[critical\]/);
      assert.match(report, /\[medium\]/);
      assert.strictEqual((await readManifest(manifestPath)).rune.version, '0.0.1');
    } finally {
      await rm(outputRoot, { recursive: true, force: true });
    }
  });
});
