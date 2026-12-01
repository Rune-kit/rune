/**
 * Golden build test — byte-level lock on compiled output.
 *
 * Every non-Claude adapter compiles a tiny fixture mesh (2 core skills, a router,
 * a split pack) into a temp dir, and the resulting file hashes must match
 * `fixtures/golden/expected/<platform>.json`. The fixture is deliberately small
 * and frozen so editing a real skill does NOT invalidate these goldens — only a
 * change to the compiler (transform, header/footer, reference rewriting, index
 * generation, adapter post-processing) does.
 *
 * Refresh intentionally:
 *   RUNE_UPDATE_GOLDEN=1 node --test compiler/__tests__/golden-build.test.js
 * then review the golden diff before committing. A golden change means compiled
 * output changed for every user of that platform.
 */

import assert from 'node:assert';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { getAdapter, listPlatforms } from '../adapters/index.js';
import { buildAll } from '../emitter.js';
import { snapshotOutput } from '../lib/build-manifest.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE_ROOT = path.join(HERE, 'fixtures', 'golden');
const GOLDEN_DIR = path.join(FIXTURE_ROOT, 'expected');
const UPDATE = process.env.RUNE_UPDATE_GOLDEN === '1';

/** Claude Code is source-passthrough: buildAll returns without emitting. */
const PLATFORMS = listPlatforms().filter((platform) => platform !== 'claude');

/**
 * Compile the fixture into a throwaway dir and hash everything.
 *
 * @param {string} platform
 * @returns {Promise<{ files: Record<string,string>, stats: object }>}
 */
async function compileFixture(platform) {
  const adapter = getAdapter(platform);
  const outputRoot = await mkdtemp(path.join(os.tmpdir(), `rune-golden-${platform}-`));
  try {
    const stats = await buildAll({
      runeRoot: FIXTURE_ROOT,
      outputRoot,
      adapter,
      disabledSkills: [],
      enabledPacks: null,
      tierSources: {},
    });

    assert.deepStrictEqual(
      stats.errors ?? [],
      [],
      `fixture build reported errors for ${platform}: ${JSON.stringify(stats.errors)}`,
    );

    const files = await snapshotOutput({
      outputRoot,
      outputDir: adapter.outputDir,
      externalFiles: stats.externalFiles ?? [],
    });

    assert.ok(Object.keys(files).length > 0, `no files emitted for ${platform}`);
    return { files, stats };
  } finally {
    await rm(outputRoot, { recursive: true, force: true });
  }
}

/** Human-readable list of hash-level differences between two snapshots. */
function describeDiff(expected, actual) {
  const lines = [];
  for (const [file, hash] of Object.entries(expected)) {
    if (!(file in actual)) lines.push(`  - ${file} (missing)`);
    else if (actual[file] !== hash) lines.push(`  ~ ${file} (changed)`);
  }
  for (const file of Object.keys(actual)) {
    if (!(file in expected)) lines.push(`  + ${file} (new)`);
  }
  return lines.join('\n');
}

for (const platform of PLATFORMS) {
  describe(`golden build — ${platform}`, () => {
    test('compiled output matches the committed fingerprint', async () => {
      const { files } = await compileFixture(platform);

      if (UPDATE) {
        await mkdir(GOLDEN_DIR, { recursive: true });
        await writeFile(
          path.join(GOLDEN_DIR, `${platform}.json`),
          `${JSON.stringify({ platform, files }, null, 2)}\n`,
          'utf8',
        );
        return;
      }

      let golden;
      try {
        golden = JSON.parse(await readFile(path.join(GOLDEN_DIR, `${platform}.json`), 'utf8'));
      } catch {
        assert.fail(
          `missing golden for ${platform} — run RUNE_UPDATE_GOLDEN=1 node --test compiler/__tests__/golden-build.test.js`,
        );
      }

      assert.deepStrictEqual(
        files,
        golden.files,
        `compiled output changed for ${platform}. If this is intentional, refresh the golden.\n${describeDiff(golden.files, files)}`,
      );
    });

    test('two builds of the same source are byte-identical', async () => {
      const first = await compileFixture(platform);
      const second = await compileFixture(platform);
      assert.deepStrictEqual(
        first.files,
        second.files,
        `build is not deterministic for ${platform} — something emits a timestamp or unordered data\n${describeDiff(first.files, second.files)}`,
      );
    });
  });
}

test('goldens only exist for known platforms', async () => {
  const { readdir } = await import('node:fs/promises');
  const entries = await readdir(GOLDEN_DIR).catch(() => []);
  const names = entries.filter((f) => f.endsWith('.json')).map((f) => f.replace(/\.json$/, ''));
  for (const name of names) {
    assert.ok(PLATFORMS.includes(name), `stale golden for removed platform: ${name}`);
  }
  assert.strictEqual(names.length, PLATFORMS.length, 'every platform needs a golden (or refresh them all)');
});
