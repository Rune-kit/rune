import assert from 'node:assert';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';
import {
  CONFIG_FILE,
  CONFIG_KEYS,
  DEFAULT_CONFIG,
  ENV_BINDINGS,
  editDistance,
  findUnknownKeys,
  formatConfigExplain,
  formatValue,
  getPath,
  leafPaths,
  MIGRATIONS,
  migrateConfig,
  resolveConfig,
  suggestKey,
} from '../lib/config.js';

async function projectWith(config) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'rune-config-test-'));
  if (config !== undefined) {
    await writeFile(
      path.join(root, CONFIG_FILE),
      typeof config === 'string' ? config : JSON.stringify(config, null, 2),
      'utf8',
    );
  }
  return root;
}

describe('dotted paths', () => {
  test('getPath walks objects and survives missing branches', () => {
    const obj = { a: { b: { c: 1 } }, list: [1, 2] };
    assert.strictEqual(getPath(obj, 'a.b.c'), 1);
    assert.strictEqual(getPath(obj, 'a.nope.c'), undefined);
    assert.deepStrictEqual(getPath(obj, 'list'), [1, 2]);
    assert.strictEqual(getPath(obj, ''), obj);
  });

  test('leafPaths flattens objects but keeps arrays whole', () => {
    assert.deepStrictEqual(leafPaths({ a: { b: 1, c: [1, 2] }, d: 'x' }).sort(), ['a.b', 'a.c', 'd']);
  });
});

describe('suggestions', () => {
  test('editDistance is symmetric and exact', () => {
    assert.strictEqual(editDistance('abc', 'abc'), 0);
    assert.strictEqual(editDistance('abc', 'abd'), 1);
    assert.strictEqual(editDistance('abc', 'ab'), 1);
    assert.strictEqual(editDistance('', 'abc'), 3);
  });

  test('suggestKey finds a close key and refuses a distant one', () => {
    assert.strictEqual(suggestKey('platfrom'), 'platform');
    assert.strictEqual(suggestKey('output.idx'), 'output.index');
    assert.strictEqual(suggestKey('zzzzzzzzzz'), null);
  });

  test('findUnknownKeys flags unknown roots and unknown children', () => {
    const unknown = findUnknownKeys({
      platform: 'codex',
      platfrom: 'x',
      skills: { disabled: [], disabeld: [] },
      output: { index: true },
      version: 1,
    });
    const keys = unknown.map((u) => u.key).sort();
    assert.deepStrictEqual(keys, ['platfrom', 'skills.disabeld']);
    assert.strictEqual(unknown.find((u) => u.key === 'platfrom').suggestion, 'platform');
  });

  test('findUnknownKeys ignores non-objects', () => {
    assert.deepStrictEqual(findUnknownKeys(null), []);
    assert.deepStrictEqual(findUnknownKeys([]), []);
  });
});

describe('resolveConfig', () => {
  test('no file → defaults, exists=false', async () => {
    const root = await projectWith(undefined);
    try {
      const loaded = await resolveConfig({ projectRoot: root, env: {} });
      assert.strictEqual(loaded.exists, false);
      assert.strictEqual(loaded.config.platform, null);
      assert.strictEqual(loaded.config.source, '@rune-kit/rune');
      assert.deepStrictEqual(loaded.config.skills.disabled, []);
      assert.strictEqual(loaded.config.extensions.enabled, null);
      assert.strictEqual(loaded.config.output.index, true);
      assert.strictEqual(loaded.config.output.manifest, true);
      for (const key of CONFIG_KEYS) assert.strictEqual(loaded.sources[key], 'default');
      assert.deepStrictEqual(loaded.warnings, []);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test('file values are used and marked as such', async () => {
    const root = await projectWith({
      $schema: 'https://rune-kit.github.io/rune/config-schema.json',
      version: 1,
      platform: 'cursor',
      skills: { disabled: ['cook', 'ship'] },
      extensions: { enabled: ['ui'] },
      output: { index: false },
      tiers: { pro: '../Pro/extensions' },
    });
    try {
      const loaded = await resolveConfig({ projectRoot: root, env: {} });
      assert.strictEqual(loaded.exists, true);
      assert.strictEqual(loaded.config.platform, 'cursor');
      assert.deepStrictEqual(loaded.config.skills.disabled, ['cook', 'ship']);
      assert.deepStrictEqual(loaded.config.extensions.enabled, ['ui']);
      assert.strictEqual(loaded.config.output.index, false);
      assert.strictEqual(loaded.config.tiers.pro, '../Pro/extensions');
      assert.strictEqual(loaded.sources.platform, CONFIG_FILE);
      assert.strictEqual(loaded.sources['output.index'], CONFIG_FILE);
      assert.strictEqual(loaded.config.$schema, 'https://rune-kit.github.io/rune/config-schema.json');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test('env beats file, CLI beats env', async () => {
    const root = await projectWith({ version: 1, platform: 'cursor' });
    try {
      const envOnly = await resolveConfig({ projectRoot: root, env: { RUNE_PLATFORM: 'codex' } });
      assert.strictEqual(envOnly.config.platform, 'codex');
      assert.strictEqual(envOnly.sources.platform, 'env:RUNE_PLATFORM');

      const withCli = await resolveConfig({
        projectRoot: root,
        env: { RUNE_PLATFORM: 'codex' },
        args: { platform: 'windsurf' },
      });
      assert.strictEqual(withCli.config.platform, 'windsurf');
      assert.strictEqual(withCli.sources.platform, 'cli');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test('env csv lists are split, and "none" means empty', async () => {
    const root = await projectWith(undefined);
    try {
      const loaded = await resolveConfig({
        projectRoot: root,
        env: { RUNE_DISABLE_SKILLS: 'cook, ship', RUNE_EXTENSIONS: 'ui, zalo' },
      });
      assert.deepStrictEqual(loaded.config.skills.disabled, ['cook', 'ship']);
      assert.deepStrictEqual(loaded.config.extensions.enabled, ['ui', 'zalo']);

      const none = await resolveConfig({
        projectRoot: root,
        env: { RUNE_DISABLE_SKILLS: 'none', RUNE_EXTENSIONS: 'all' },
      });
      assert.deepStrictEqual(none.config.skills.disabled, []);
      assert.strictEqual(none.config.extensions.enabled, null);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test('CLI disable flag is a csv string', async () => {
    const root = await projectWith({ version: 1, platform: 'codex', skills: { disabled: ['old'] } });
    try {
      const loaded = await resolveConfig({ projectRoot: root, env: {}, args: { disable: 'a,b' } });
      assert.deepStrictEqual(loaded.config.skills.disabled, ['a', 'b']);
      assert.strictEqual(loaded.sources['skills.disabled'], 'cli');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test('unknown keys produce warnings with suggestions', async () => {
    const root = await projectWith({ version: 1, platform: 'codex', platfrom: 'cursor' });
    try {
      const loaded = await resolveConfig({ projectRoot: root, env: {} });
      assert.strictEqual(loaded.warnings.length, 1);
      assert.match(loaded.warnings[0], /unknown config key "platfrom"/);
      assert.match(loaded.warnings[0], /did you mean "platform"/);
      assert.strictEqual(loaded.config.platform, 'codex', 'the known key still wins');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test('broken JSON warns instead of throwing', async () => {
    const root = await projectWith('{ not json');
    try {
      const loaded = await resolveConfig({ projectRoot: root, env: {} });
      assert.strictEqual(loaded.warnings.length, 1);
      assert.match(loaded.warnings[0], /not valid JSON/);
      assert.strictEqual(loaded.config.platform, null);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test('a JSON array config is rejected with a warning', async () => {
    const root = await projectWith('[]');
    try {
      const loaded = await resolveConfig({ projectRoot: root, env: {} });
      assert.strictEqual(loaded.warnings.length, 1);
      assert.match(loaded.warnings[0], /must be a JSON object/);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test('empty tiers are omitted so snapshots stay clean', async () => {
    const root = await projectWith({ version: 1, platform: 'codex' });
    try {
      const loaded = await resolveConfig({ projectRoot: root, env: {} });
      assert.strictEqual('tiers' in loaded.config, false);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

describe('formatConfigExplain', () => {
  test('renders every key with its source', async () => {
    const root = await projectWith({ version: 1, platform: 'cursor' });
    try {
      const loaded = await resolveConfig({ projectRoot: root, env: { RUNE_DISABLE_SKILLS: 'cook' } });
      const text = formatConfigExplain(loaded);
      assert.match(text, /platform\s+cursor\s+rune\.config\.json/);
      assert.match(text, /skills\.disabled\s+cook\s+env:RUNE_DISABLE_SKILLS/);
      assert.match(text, /Precedence: defaults/);
      assert.match(text, new RegExp(Object.values(ENV_BINDINGS)[0]));
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test('a single key prints value and provenance', async () => {
    const root = await projectWith({ version: 1, platform: 'codex' });
    try {
      const loaded = await resolveConfig({ projectRoot: root, env: {} });
      assert.match(formatConfigExplain(loaded, 'platform'), /platform = codex\s+\(rune\.config\.json\)/);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test('unknown key suggests a replacement', async () => {
    const root = await projectWith({ version: 1, platform: 'codex' });
    try {
      const loaded = await resolveConfig({ projectRoot: root, env: {} });
      const text = formatConfigExplain(loaded, 'platfrom');
      assert.match(text, /Unknown config key: platfrom/);
      assert.match(text, /Did you mean "platform"\?/);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test('formatValue renders arrays and nulls', () => {
    assert.strictEqual(formatValue(null), '(none)');
    assert.strictEqual(formatValue([]), '(empty)');
    assert.strictEqual(formatValue(['a', 'b']), 'a, b');
    assert.strictEqual(formatValue(true), 'true');
  });
});

describe('migrateConfig', () => {
  test('adds a missing version', () => {
    const result = migrateConfig({ platform: 'codex' });
    assert.strictEqual(result.ok, true);
    assert.strictEqual(result.config.version, 1);
    assert.strictEqual(result.changes.length, 1);
    assert.match(result.changes[0], /added missing "version"/);
  });

  test('current version is a no-op', () => {
    const result = migrateConfig({ version: 1, platform: 'codex' });
    assert.strictEqual(result.ok, true);
    assert.deepStrictEqual(result.changes, []);
    assert.strictEqual(result.toVersion, 1);
  });

  test('refuses a config from a newer Rune', () => {
    const result = migrateConfig({ version: 7 });
    assert.strictEqual(result.ok, true);
    assert.match(result.error, /newer than this Rune/);
  });

  test('rejects non-objects and invalid versions', () => {
    assert.strictEqual(migrateConfig(null).ok, false);
    assert.strictEqual(migrateConfig([]).ok, false);
    assert.strictEqual(migrateConfig({ version: 'abc' }).ok, false);
    assert.strictEqual(migrateConfig({ version: 0 }).ok, false);
  });

  test('reports a missing migration path instead of guessing', () => {
    const result = migrateConfig({ version: 1 }, { target: 3 });
    assert.strictEqual(result.ok, false);
    assert.match(result.error, /no migration path from config version 1 to 3/);
  });

  test('applies registered migrations in order', () => {
    MIGRATIONS.push({
      from: 1,
      to: 2,
      apply(config) {
        config.platform ??= 'generic';
        return ['filled platform'];
      },
    });
    try {
      const result = migrateConfig({ version: 1 }, { target: 2 });
      assert.strictEqual(result.ok, true);
      assert.strictEqual(result.config.version, 2);
      assert.strictEqual(result.config.platform, 'generic');
      assert.deepStrictEqual(result.changes, ['filled platform']);
    } finally {
      MIGRATIONS.pop();
    }
  });

  test('DEFAULT_CONFIG is frozen and complete', () => {
    assert.ok(Object.isFrozen(DEFAULT_CONFIG));
    for (const key of CONFIG_KEYS.filter((k) => !k.startsWith('tiers.'))) {
      assert.notStrictEqual(getPath(DEFAULT_CONFIG, key), undefined, `default missing for ${key}`);
    }
    // Tier paths are machine-local: absent means "no tier", never a default path.
    assert.deepStrictEqual(DEFAULT_CONFIG.tiers, {});
  });
});
