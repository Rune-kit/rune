import assert from 'node:assert';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';
import {
  generateOpenCodeFiles,
  mergeOpencodeConfig,
  opencodePaths,
  renderAgent,
  renderCommand,
  sourceCounts,
  stripOpencodeConfig,
} from '../lib/opencode-artifacts.js';
import { detectOpenCodeVersion, parseMajor, resolveOpenCodeVersion } from '../lib/opencode-version.js';

let tmpRoot;
beforeEach(async () => {
  tmpRoot = await mkdtemp(path.join(tmpdir(), 'rune-oc-art-'));
});
afterEach(async () => {
  if (tmpRoot) await rm(tmpRoot, { recursive: true, force: true });
});

const AGENT = `---
name: reviewer
description: "Review code. Every finding needs file:line evidence."
model: sonnet
tools: Read, Glob, Grep
---

You review code.
`;

describe('opencode version detection', () => {
  test('parseMajor reads the CLI banner and bare versions', () => {
    assert.strictEqual(parseMajor('opencode v2.4.3'), 2);
    assert.strictEqual(parseMajor('1.18.29'), 1);
    assert.strictEqual(parseMajor('3.0.0'), 2);
    assert.strictEqual(parseMajor('not a version'), null);
  });

  test('env override wins over the binary', () => {
    const detected = detectOpenCodeVersion({ env: { RUNE_OPENCODE_VERSION: '1.9.0' }, run: () => ({ status: 1 }) });
    assert.strictEqual(detected.major, 1);
    assert.strictEqual(detected.source, 'env');
  });

  test('falls back to v2 when nothing answers', () => {
    assert.strictEqual(resolveOpenCodeVersion({ env: {}, run: () => ({ error: new Error('missing') }) }), 2);
  });

  test('an explicit flag wins', () => {
    assert.strictEqual(resolveOpenCodeVersion({ flag: '1', env: { RUNE_OPENCODE_VERSION: '2' } }), 1);
  });
});

describe('opencode agent rendering', () => {
  test('maps a read-only Claude tool list to denied OpenCode actions', () => {
    const out = renderAgent({ name: 'rune-reviewer', content: AGENT });
    assert.match(out, /^---\nname: rune-reviewer\n/m);
    assert.match(out, /mode: subagent/);
    assert.match(out, /action: edit[\s\S]*effect: deny/);
    assert.match(out, /action: shell[\s\S]*effect: deny/);
    assert.match(out, /action: webfetch[\s\S]*effect: deny/);
    assert.match(out, /action: websearch[\s\S]*effect: deny/);
    assert.match(out, /You review code\.\n$/);
  });

  test('keeps write and shell when the source agent has them', () => {
    const out = renderAgent({
      name: 'rune-coder',
      content: '---\ndescription: coder\ntools: Read, Write, Edit, Bash, Glob, Grep\n---\n\nBuild.\n',
    });
    assert.doesNotMatch(out, /action: edit/);
    assert.doesNotMatch(out, /action: shell/);
    assert.match(out, /action: webfetch[\s\S]*effect: deny/);
  });

  test('v1 uses the legacy permission map', () => {
    const out = renderAgent({ name: 'rune-reviewer', content: AGENT, version: 1 });
    assert.match(out, /permission:\n {2}edit: deny/);
    assert.doesNotMatch(out, /permissions:/);
  });
});

describe('opencode command rendering', () => {
  test('turns the router into a $ARGUMENTS template', () => {
    const out = renderCommand({
      content: '---\ndescription: "Rune router"\n---\n\n### Orchestrators\n- `/rune cook`\n',
    });
    assert.match(out, /description: "Rune router"/);
    assert.match(out, /Route this Rune request: \$ARGUMENTS/);
    assert.match(out, /`\/rune cook`/);
  });
});

describe('opencode config merge', () => {
  test('preserves user MCP servers and user permissions', () => {
    const existing = {
      $schema: 'https://opencode.ai/config.json',
      mcp: { servers: { 'companion-agent': { type: 'local', command: ['companion'] } } },
      permissions: [{ action: 'shell', resource: '*', effect: 'ask' }],
    };
    const merged = mergeOpencodeConfig(existing, 2);
    assert.deepStrictEqual(merged.mcp.servers['companion-agent'], { type: 'local', command: ['companion'] });
    assert.strictEqual(merged.mcp.servers.rune.type, 'remote');
    assert.strictEqual(merged.mcp.servers.rune.oauth, false);
    assert.strictEqual(merged.mcp.servers.rune.headers.Authorization, 'Bearer {env:RUNE_KEY}');
    assert.deepStrictEqual(merged.permissions[0], { action: 'shell', resource: '*', effect: 'ask' });
    assert.ok(merged.permissions.some((r) => r.action === 'skill' && r.resource === 'rune-*'));
  });

  test('is idempotent', () => {
    const once = mergeOpencodeConfig({ permissions: [] }, 2);
    const twice = mergeOpencodeConfig(once, 2);
    assert.deepStrictEqual(twice, once);
  });

  test('strip removes only Rune-owned entries', () => {
    const merged = mergeOpencodeConfig(
      {
        mcp: { servers: { 'companion-agent': { type: 'local', command: ['companion'] } } },
        permissions: [{ action: 'shell', resource: '*', effect: 'ask' }],
      },
      2,
    );
    const stripped = stripOpencodeConfig(merged, 2);
    assert.deepStrictEqual(stripped.mcp.servers, { 'companion-agent': { type: 'local', command: ['companion'] } });
    assert.deepStrictEqual(stripped.permissions, [{ action: 'shell', resource: '*', effect: 'ask' }]);
    assert.strictEqual(stripped.$schema, undefined);
  });

  test('v1 writes a flat mcp entry', () => {
    const merged = mergeOpencodeConfig({}, 1);
    assert.strictEqual(merged.mcp.rune.enabled, true);
    assert.strictEqual(merged.mcp.servers, undefined);
    assert.strictEqual(merged.permissions, undefined);
  });
});

describe('sourceCounts', () => {
  test('counts core skills and packs from a source root', async () => {
    for (const name of ['alpha', 'beta', 'empty']) {
      await mkdir(path.join(tmpRoot, 'skills', name), { recursive: true });
    }
    await mkdir(path.join(tmpRoot, 'extensions', 'pack'), { recursive: true });
    await writeFile(path.join(tmpRoot, 'skills', 'alpha', 'SKILL.md'), '# a\n');
    await writeFile(path.join(tmpRoot, 'skills', 'beta', 'SKILL.md'), '# b\n');
    await writeFile(path.join(tmpRoot, 'extensions', 'pack', 'PACK.md'), '# p\n');
    assert.deepStrictEqual(await sourceCounts(tmpRoot), { coreSkillCount: 2, packCount: 1 });
  });

  test('returns zeros for a missing tree', async () => {
    assert.deepStrictEqual(await sourceCounts(path.join(tmpRoot, 'nope')), { coreSkillCount: 0, packCount: 0 });
  });
});

describe('opencode file generation', () => {
  async function seedSource() {
    await mkdir(path.join(tmpRoot, 'agents'), { recursive: true });
    await mkdir(path.join(tmpRoot, 'commands'), { recursive: true });
    await writeFile(path.join(tmpRoot, 'agents', 'reviewer.md'), AGENT);
    await writeFile(path.join(tmpRoot, 'commands', 'rune.md'), '---\ndescription: "Rune router"\n---\n\nRoute it.\n');
    await writeFile(path.join(tmpRoot, 'package.json'), JSON.stringify({ version: '9.9.9' }));
  }

  test('emits agents, command, plugin, config and an AGENTS.md block', async () => {
    await seedSource();
    const output = await mkdtemp(path.join(tmpdir(), 'rune-oc-out-'));
    try {
      const files = await generateOpenCodeFiles({ runeRoot: tmpRoot, outputRoot: output, stats: { skillCount: 3 } });
      const byPath = Object.fromEntries(files.map((f) => [f.path, f.content]));

      assert.ok(byPath['.opencode/agents/rune-reviewer.md'].includes('name: rune-reviewer'));
      assert.ok(byPath['.opencode/commands/rune.md'].includes('$ARGUMENTS'));
      assert.ok(byPath['.opencode/plugins/rune/index.ts'].includes('Plugin.define'));
      assert.ok(byPath['.opencode/plugins/rune/index.ts'].includes('"9.9.9"'));
      assert.ok(byPath['.opencode/opencode.json'].includes('"rune"'));
      assert.ok(byPath['AGENTS.md'].includes('<!-- rune:opencode:start -->'));
    } finally {
      await rm(output, { recursive: true, force: true });
    }
  });

  test('merges an existing AGENTS.md and user config without duplicating blocks', async () => {
    await seedSource();
    const output = await mkdtemp(path.join(tmpdir(), 'rune-oc-out-'));
    try {
      await mkdir(path.join(output, '.opencode'), { recursive: true });
      await writeFile(path.join(output, 'AGENTS.md'), '# User rules\n\nKeep me.\n');
      await writeFile(
        path.join(output, '.opencode', 'opencode.json'),
        JSON.stringify({ mcp: { servers: { 'companion-agent': { type: 'local', command: ['companion'] } } } }),
      );

      const first = await generateOpenCodeFiles({ runeRoot: tmpRoot, outputRoot: output });
      const second = await generateOpenCodeFiles({ runeRoot: tmpRoot, outputRoot: output });
      assert.deepStrictEqual(second, first);

      const agents = first.find((f) => f.path === 'AGENTS.md').content;
      assert.strictEqual(agents.match(/rune:opencode:start/g).length, 1);
      assert.match(agents, /Keep me\./);

      const config = JSON.parse(first.find((f) => f.path === '.opencode/opencode.json').content);
      assert.ok(config.mcp.servers['companion-agent']);
      assert.strictEqual(config.mcp.servers.rune.url, 'http://127.0.0.1:8787/mcp');

      // Real `rune build` runs write to disk; the merge must stay byte-identical
      // across rebuilds instead of growing a blank line per run.
      for (const file of first) {
        await mkdir(path.dirname(path.join(output, file.path)), { recursive: true });
        await writeFile(path.join(output, file.path), file.content);
      }
      let previous = await readFile(path.join(output, 'AGENTS.md'), 'utf-8');
      for (let run = 0; run < 3; run += 1) {
        for (const file of await generateOpenCodeFiles({ runeRoot: tmpRoot, outputRoot: output })) {
          await mkdir(path.dirname(path.join(output, file.path)), { recursive: true });
          await writeFile(path.join(output, file.path), file.content);
        }
        const current = await readFile(path.join(output, 'AGENTS.md'), 'utf-8');
        assert.strictEqual(current, previous, 'AGENTS.md must not change between builds');
        previous = current;
      }
    } finally {
      await rm(output, { recursive: true, force: true });
    }
  });

  test('never clobbers a config it cannot parse', async () => {
    await seedSource();
    const output = await mkdtemp(path.join(tmpdir(), 'rune-oc-out-'));
    try {
      await mkdir(path.join(output, '.opencode'), { recursive: true });
      await writeFile(path.join(output, '.opencode', 'opencode.json'), '{ broken');
      const files = await generateOpenCodeFiles({ runeRoot: tmpRoot, outputRoot: output });
      assert.strictEqual(
        files.find((f) => f.path === '.opencode/opencode.json'),
        undefined,
      );
      assert.strictEqual(await readFile(path.join(output, '.opencode', 'opencode.json'), 'utf-8'), '{ broken');
    } finally {
      await rm(output, { recursive: true, force: true });
    }
  });

  test('v1 uses the legacy plugin path', () => {
    assert.strictEqual(opencodePaths(1).pluginPath, '.opencode/plugin/rune.js');
    assert.strictEqual(opencodePaths(2).pluginPath, '.opencode/plugins/rune/index.ts');
  });
});
