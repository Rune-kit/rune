import assert from 'node:assert';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import * as opencode from '../adapters/hooks/opencode.js';
import { installHooks } from '../commands/hooks/install.js';
import { hookStatus } from '../commands/hooks/status.js';
import { uninstallHooks } from '../commands/hooks/uninstall.js';
import { renderPlugin } from '../lib/opencode-artifacts.js';

const PLUGIN = '.opencode/plugins/rune/index.ts';
const CONFIG = '.opencode/opencode.json';

let tmpRoot;
beforeEach(async () => {
  tmpRoot = await mkdtemp(path.join(tmpdir(), 'rune-opencode-'));
});
afterEach(async () => {
  if (tmpRoot) await rm(tmpRoot, { recursive: true, force: true });
});

async function seed() {
  await mkdir(path.join(tmpRoot, '.opencode'), { recursive: true });
}

const exists = (rel) => existsSync(path.join(tmpRoot, rel));
const readJson = async (rel) => JSON.parse(await readFile(path.join(tmpRoot, rel), 'utf-8'));

const PLUGIN_STUB = 'export const Plugin = { define: (def) => def };\n';
const CHILD_STUB = [
  'export const calls = [];',
  'export const responses = [];',
  'export function spawnSync(command, args, opts) {',
  '  calls.push({ command, args, opts });',
  '  return responses.shift() || { status: 0, stdout: "", stderr: "" };',
  '}',
  '',
].join('\n');

/**
 * Execute a generated plugin with the OpenCode runtime + child_process stubbed,
 * so the hook wiring is exercised instead of grepped.
 */
async function loadPlugin({ version = 2, preset = 'gentle' } = {}) {
  const dir = await mkdtemp(path.join(tmpdir(), 'rune-oc-plugin-'));
  await writeFile(path.join(dir, 'stub-plugin.mjs'), PLUGIN_STUB);
  await writeFile(path.join(dir, 'stub-child.mjs'), CHILD_STUB);
  // A real file the plugin can stat when RUNE_BIN is set.
  await writeFile(path.join(dir, 'rune-bin.js'), '// local checkout stub\n');
  const source = renderPlugin({ version, preset, runeVersion: '9.9.9' })
    .replace('from "@opencode/plugin"', 'from "./stub-plugin.mjs"')
    .replace('from "node:child_process"', 'from "./stub-child.mjs"');
  await writeFile(path.join(dir, 'plugin.mjs'), source);
  const mod = await import(pathToFileURL(path.join(dir, 'plugin.mjs')).href);
  const child = await import(pathToFileURL(path.join(dir, 'stub-child.mjs')).href);
  return { plugin: mod.default, child, dir, runeBin: path.join(dir, 'rune-bin.js') };
}

describe('opencode hooks adapter', () => {
  test('detect() follows .opencode/', async () => {
    assert.strictEqual(opencode.detect(tmpRoot), false);
    await seed();
    assert.strictEqual(opencode.detect(tmpRoot), true);
  });

  test('emit writes a v2 Plugin.define plugin wired to hook-dispatch', async () => {
    await seed();
    const plan = await opencode.emit({ preset: 'gentle', projectRoot: tmpRoot });
    const plugin = plan.files.find((f) => f.path === path.join(tmpRoot, PLUGIN));
    assert.ok(plugin, 'plugin file planned');
    assert.match(plugin.content, /Plugin\.define/);
    assert.match(plugin.content, /ctx\.tool\.hook\("execute\.before"/);
    assert.match(plugin.content, /--format", "opencode"/);
    assert.match(plugin.content, /const GENTLE = true;/);
    const agentsMd = plan.files.find((f) => f.path === path.join(tmpRoot, 'AGENTS.md'));
    assert.ok(agentsMd, 'AGENTS.md planned');
    assert.match(agentsMd.content, /Rune compiles 67 core skills \+ 14 packs/, 'counts must not default to 0');
  });

  test('strict preset bakes GENTLE = false', async () => {
    await seed();
    const plan = await opencode.emit({ preset: 'strict', projectRoot: tmpRoot });
    const plugin = plan.files.find((f) => f.path === path.join(tmpRoot, PLUGIN));
    assert.match(plugin.content, /const GENTLE = false;/);
  });

  test('install preserves user config and AGENTS.md, then uninstall restores them', async () => {
    await seed();
    await writeFile(
      path.join(tmpRoot, CONFIG),
      JSON.stringify({
        mcp: { servers: { 'companion-agent': { type: 'local', command: ['companion'] } } },
        permissions: [{ action: 'shell', resource: '*', effect: 'ask' }],
      }),
    );
    await writeFile(path.join(tmpRoot, 'AGENTS.md'), '# User rules\n\nKeep me.\n');

    await installHooks(tmpRoot, { platform: 'opencode', preset: 'gentle' });
    assert.ok(exists(PLUGIN));
    const config = await readJson(CONFIG);
    assert.ok(config.mcp.servers['companion-agent']);
    assert.ok(config.mcp.servers.rune);
    assert.ok(config.permissions.some((r) => r.resource === 'rune-*'));
    assert.match(await readFile(path.join(tmpRoot, 'AGENTS.md'), 'utf-8'), /Keep me\./);

    await uninstallHooks(tmpRoot, { platform: 'opencode' });
    assert.strictEqual(exists(PLUGIN), false);
    const after = await readJson(CONFIG);
    assert.deepStrictEqual(after.mcp.servers, { 'companion-agent': { type: 'local', command: ['companion'] } });
    assert.deepStrictEqual(after.permissions, [{ action: 'shell', resource: '*', effect: 'ask' }]);
  });

  test('install is idempotent', async () => {
    await seed();
    await installHooks(tmpRoot, { platform: 'opencode', preset: 'strict' });
    const first = await readFile(path.join(tmpRoot, PLUGIN), 'utf-8');
    await installHooks(tmpRoot, { platform: 'opencode', preset: 'strict' });
    assert.strictEqual(await readFile(path.join(tmpRoot, PLUGIN), 'utf-8'), first);
    const config = await readJson(CONFIG);
    assert.strictEqual(config.permissions.filter((r) => r.resource === 'rune-*').length, 2);
  });

  test('status reports the plugin and preset', async () => {
    await seed();
    await installHooks(tmpRoot, { platform: 'opencode', preset: 'strict' });
    const status = await hookStatus(tmpRoot, path.resolve('.'));
    const row = status.results.find((r) => r.platform === 'opencode');
    assert.ok(row);
    assert.strictEqual(row.installed, true);
    assert.strictEqual(row.preset, 'strict');
  });

  test('--preset off removes the plugin but keeps generated skills/agents', async () => {
    await seed();
    await installHooks(tmpRoot, { platform: 'opencode', preset: 'gentle' });
    assert.ok(exists('.opencode/agents/rune-reviewer.md'));
    await installHooks(tmpRoot, { platform: 'opencode', preset: 'off' });
    assert.strictEqual(exists(PLUGIN), false);
    assert.ok(exists('.opencode/agents/rune-reviewer.md'));
  });
});

describe('generated plugin behaviour (v2 runtime contract)', () => {
  const savedBin = process.env.RUNE_BIN;
  const savedNode = process.env.RUNE_NODE;

  afterEach(() => {
    if (savedBin === undefined) delete process.env.RUNE_BIN;
    else process.env.RUNE_BIN = savedBin;
    if (savedNode === undefined) delete process.env.RUNE_NODE;
    else process.env.RUNE_NODE = savedNode;
  });

  async function setupPlugin(options = {}) {
    const { runeBin, runeNode, ...pluginOptions } = options;
    const { plugin, child, runeBin: fixture, dir } = await loadPlugin(pluginOptions);
    // `runeBin: true` means "the temp file this test just created".
    const bin = runeBin === true ? fixture : runeBin;
    if (bin === undefined) delete process.env.RUNE_BIN;
    else process.env.RUNE_BIN = bin;
    if (runeNode === undefined) delete process.env.RUNE_NODE;
    else process.env.RUNE_NODE = runeNode;
    const registered = [];
    const subscribed = [];
    const ctx = {
      tool: {
        async hook(name, callback) {
          registered.push({ name, callback });
        },
      },
      event: {
        subscribe(params) {
          subscribed.push(params);
          return (async function* empty() {})();
        },
      },
    };
    const cleanup = await plugin.setup(ctx);
    return { plugin, child, registered, subscribed, cleanup, dir };
  }

  test('registers the documented v2 hooks and idle subscription', async () => {
    const { plugin, registered, subscribed } = await setupPlugin();
    assert.strictEqual(plugin.id, 'rune');
    assert.deepStrictEqual(
      registered.map((r) => r.name),
      ['execute.before', 'execute.after'],
    );
    assert.deepStrictEqual(subscribed[0].types, ['session.idle']);
    assert.ok(subscribed[0].signal instanceof AbortSignal);
  });

  test('execute.before shells out to hook-dispatch and throws when it blocks', async () => {
    const { child, registered } = await setupPlugin({ preset: 'strict' });
    const before = registered[0].callback;

    child.responses.push({ status: 2, stdout: '', stderr: 'hardcoded secret in src/a.js' });
    assert.throws(() => before({ tool: 'bash', input: { command: 'cat .env' } }), /hardcoded secret/);

    const call = child.calls[0];
    assert.strictEqual(call.command, 'npx');
    assert.deepStrictEqual(call.args, [
      '--yes',
      '@rune-kit/rune@9.9.9',
      'hook-dispatch',
      'preflight',
      '--format',
      'opencode',
    ]);
    assert.strictEqual(call.opts.shell, process.platform === 'win32');
    assert.strictEqual(call.opts.windowsHide, true);
    assert.deepStrictEqual(JSON.parse(call.opts.input), {
      hook_event_name: 'PreToolUse',
      tool_name: 'Bash',
      tool_input: { command: 'cat .env' },
    });
  });

  test('gentle preset passes --gentle and a non-blocking status is tolerated', async () => {
    const { child, registered } = await setupPlugin({ preset: 'gentle' });
    child.responses.push({ status: 0, stdout: '', stderr: 'would block: hardcoded secret' });
    await registered[0].callback({ tool: 'edit', input: { filePath: 'src/a.js' } });
    const call = child.calls[0];
    assert.ok(call.args.includes('--gentle'));
    assert.strictEqual(JSON.parse(call.opts.input).tool_name, 'Edit');
    assert.strictEqual(JSON.parse(call.opts.input).tool_input.file_path, 'src/a.js');
  });

  test('RUNE_BIN swaps npx for the local binary without a shell', async () => {
    const { child, registered, dir } = await setupPlugin({ runeBin: true });
    child.responses.push({ status: 0, stdout: '', stderr: '' });
    await registered[0].callback({ tool: 'read', input: { path: 'README.md' } });
    const call = child.calls[0];
    // process.execPath inside OpenCode is the OpenCode binary, not Node.
    assert.strictEqual(call.command, 'node');
    assert.strictEqual(call.args[0], path.join(dir, 'rune-bin.js'));
    assert.strictEqual(call.opts.shell, false);
    assert.strictEqual(call.opts.windowsHide, true);
  });

  test('forwards the runtime session id to the hook payload', async () => {
    const { child, registered } = await setupPlugin();
    child.responses.push({ status: 0, stdout: '', stderr: '' });
    await registered[0].callback({ sessionID: 'ses_abc', tool: 'read', input: { path: 'README.md' } });
    assert.strictEqual(JSON.parse(child.calls[0].opts.input).session_id, 'ses_abc');
  });

  test('RUNE_NODE overrides the interpreter used with RUNE_BIN', async () => {
    const { child, registered } = await setupPlugin({
      runeBin: true,
      runeNode: 'C:/Program Files/nodejs/node.exe',
    });
    child.responses.push({ status: 0, stdout: '', stderr: '' });
    await registered[0].callback({ tool: 'read', input: { path: 'README.md' } });
    assert.strictEqual(child.calls[0].command, 'C:/Program Files/nodejs/node.exe');
  });

  test('a deleted local checkout falls back to the published package once', async () => {
    const { child, registered } = await setupPlugin({ runeBin: path.join(tmpdir(), 'rune-missing-bin.js') });
    child.responses.push({ status: 0, stdout: '', stderr: '' }, { status: 0, stdout: '', stderr: '' });
    await registered[0].callback({ tool: 'read', input: { path: 'README.md' } });
    await registered[0].callback({ tool: 'read', input: { path: 'CHANGELOG.md' } });
    for (const call of child.calls) {
      assert.strictEqual(call.command, 'npx');
      assert.strictEqual(call.args[0], '--yes');
      assert.strictEqual(call.args[1], '@rune-kit/rune@9.9.9');
    }
  });

  test('cleanup aborts the idle subscription signal', async () => {
    const { subscribed, cleanup } = await setupPlugin();
    assert.strictEqual(subscribed[0].signal.aborted, false);
    cleanup();
    assert.strictEqual(subscribed[0].signal.aborted, true);
  });
});

describe('generated plugin behaviour (v1 runtime contract)', () => {
  const savedBin = process.env.RUNE_BIN;

  afterEach(() => {
    if (savedBin === undefined) delete process.env.RUNE_BIN;
    else process.env.RUNE_BIN = savedBin;
  });

  test('returns the documented v1 hook map and maps tool names', async () => {
    delete process.env.RUNE_BIN;
    const { plugin, child } = await loadPlugin({ version: 1, preset: 'strict' });
    const hooks = await plugin();
    assert.deepStrictEqual(Object.keys(hooks).sort(), ['event', 'tool.execute.after', 'tool.execute.before']);

    child.responses.push({ status: 2, stdout: '', stderr: 'blocked by preflight' });
    await assert.rejects(
      () => hooks['tool.execute.before']({ tool: 'write' }, { args: { filePath: 'src/a.js' } }),
      /blocked by preflight/,
    );
    assert.strictEqual(JSON.parse(child.calls[0].opts.input).tool_name, 'Write');
  });

  test('event handler ignores non-idle events and warns on the completion gate', async () => {
    const { plugin, child } = await loadPlugin({ version: 1, preset: 'gentle' });
    const hooks = await plugin();
    await hooks.event({ event: { type: 'message.updated' } });
    assert.strictEqual(child.calls.length, 0);

    child.responses.push({ status: 0, stdout: '', stderr: 'uncommitted changes' });
    await hooks.event({ event: { type: 'session.idle' } });
    assert.strictEqual(child.calls.length, 1);
    assert.deepStrictEqual(JSON.parse(child.calls[0].opts.input), {
      hook_event_name: 'Stop',
      stop_hook_active: false,
    });
  });
});
