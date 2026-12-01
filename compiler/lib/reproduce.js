/**
 * Reproducibility — verify that a build is what the manifest says it is.
 *
 * Two entry points share one comparison:
 *   - `verifyOutputAgainstManifest` hashes what is on disk (cheap, no rebuild)
 *   - `reproduceBuild` rebuilds into a temp dir and compares hashes (slow,
 *     proves the compiler still produces the same bytes)
 */

import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { buildAll } from '../emitter.js';
import {
  compareManifests,
  createManifest,
  formatManifestDiff,
  readManifest,
  snapshotConfig,
  snapshotOutput,
} from './build-manifest.js';

/**
 * Hash the current output dir and diff it against a manifest.
 *
 * Machine/env drift (Rune version, Node, OS) is skipped here: this check answers
 * "does the output still look like the manifest", not "is this the same
 * environment". Use `build --reproduce` for the full answer.
 *
 * @param {object} options
 * @param {string} options.outputRoot
 * @param {object} options.adapter
 * @param {string} options.manifestPath
 * @param {object} [options.config] - resolved config, when available
 * @param {string} [options.pathBase] - base the manifest keys are relative to
 * @returns {Promise<{ code: number, report: string, result: object|null }>}
 */
export async function verifyOutputAgainstManifest({
  outputRoot,
  adapter,
  manifestPath,
  config,
  pathBase = outputRoot,
}) {
  let expected;
  try {
    expected = await readManifest(manifestPath);
  } catch (err) {
    return { code: 2, report: `  ✗ ${err.message}`, result: null };
  }

  if (expected.build?.platform && expected.build.platform !== adapter.name) {
    return {
      code: 2,
      report: `  ✗ Manifest was built for "${expected.build.platform}" but this project targets "${adapter.name}"`,
      result: null,
    };
  }

  const externalFiles = (expected.build?.externalFiles ?? []).map((rel) => path.resolve(pathBase, rel));
  const files = await snapshotOutput({ outputRoot, outputDir: adapter.outputDir, externalFiles, pathBase });

  const actual = {
    rune: expected.rune,
    runtime: expected.runtime,
    build: {
      platform: expected.build?.platform ?? adapter.name,
      platformVersion: expected.build?.platformVersion ?? null,
      tiers: expected.build?.tiers ?? {},
      config: config ? snapshotConfig(config) : (expected.build?.config ?? null),
    },
    files,
  };

  const result = compareManifests(actual, expected);
  const report = formatManifestDiff(result, {
    manifestPath: path.basename(manifestPath),
    checked: Object.keys(expected.files ?? {}).length,
  });
  return { code: result.blocking ? 1 : 0, report, result };
}

/**
 * Rebuild from a manifest's recorded inputs into a temp dir and compare hashes.
 *
 * @param {object} options
 * @param {string} options.runeRoot
 * @param {string} options.manifestPath
 * @param {object} options.getAdapter
 * @param {object} [options.tierSources] - current tier dirs (machine-local, not in the manifest)
 * @param {object} [options.tiers] - current tier versions ({ pro: {version}, business: {version} })
 * @returns {Promise<{ code: number, report: string }>}
 */
export async function reproduceBuild({ runeRoot, manifestPath, getAdapter, tierSources = {}, tiers = {} }) {
  let expected;
  try {
    expected = await readManifest(manifestPath);
  } catch (err) {
    return { code: 2, report: `  ✗ ${err.message}` };
  }

  const platform = expected.build?.platform;
  if (!platform) return { code: 2, report: '  ✗ Manifest does not record a build platform' };

  let adapter;
  try {
    adapter = getAdapter(platform);
  } catch (err) {
    return { code: 2, report: `  ✗ ${err.message}` };
  }

  const missingTiers = ['pro', 'business'].filter(
    (tier) => (expected.build?.tiers?.[tier] ?? null) !== null && !tierSources[tier],
  );

  const tempRoot = await mkdtemp(path.join(os.tmpdir(), 'rune-reproduce-'));
  try {
    const snapshot = expected.build?.config ?? {};
    const stats = await buildAll({
      runeRoot,
      outputRoot: tempRoot,
      adapter,
      disabledSkills: snapshot.skills?.disabled ?? [],
      enabledPacks: snapshot.extensions?.enabled ?? null,
      emitIndex: snapshot.output?.index !== false,
      tierSources,
      opencodeVersion: expected.build?.platformVersion ?? null,
    });

    const actual = await createManifest({
      runeRoot,
      outputRoot: tempRoot,
      adapter,
      stats,
      config: { ...snapshot, platform },
      tiers,
      externalFiles: stats.externalFiles ?? [],
      platformVersion: expected.build?.platformVersion ?? null,
    });

    const result = compareManifests(actual, expected);
    const report = formatManifestDiff(result, {
      manifestPath: path.basename(manifestPath),
      checked: Object.keys(expected.files ?? {}).length,
    });

    const notes = missingTiers.map(
      (tier) =>
        `  ℹ tier ${tier} was part of the original build but is not available here — ` +
        'its files will show as missing',
    );

    if (stats.errors?.length) {
      notes.push(`  ℹ ${stats.errors.length} build error(s) during reproduce — run \`rune build\` to see them`);
    }

    return { code: result.blocking ? 1 : 0, report: [report, ...notes].join('\n') };
  } finally {
    await rm(tempRoot, { recursive: true, force: true }).catch(() => {});
  }
}
