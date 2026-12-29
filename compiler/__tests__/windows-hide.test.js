import assert from 'node:assert';
import cp from 'node:child_process';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

// Record the options every child process is started with. Must run before the
// serve modules are imported so their `spawn` binding sees the wrapper.
const calls = [];
const origSpawn = cp.spawn;
cp.spawn = function (cmd, args, opts) {
  calls.push({ cmd, opts: opts ?? (Array.isArray(args) ? {} : args) ?? {} });
  return origSpawn.call(this, cmd, args, opts);
};
syncBuiltinESMExports();

const { startTunnel } = await import('../serve/tunnel.js');
const { createRunner } = await import('../serve/runner.js');

const COMPILER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

describe('Windows: child processes never open a console window', () => {
  test('cloudflared tunnel is spawned with windowsHide', async () => {
    const before = calls.length;
    const script =
      "process.stderr.write('INF |  https://fake-hide-1.trycloudflare.com  |\\nINF Registered tunnel connection connIndex=0\\n'); setInterval(() => {}, 1000);";
    const t = await startTunnel({
      target: 'http://127.0.0.1:1',
      command: process.execPath,
      args: ['-e', script],
      attempts: 1,
    });
    try {
      assert.strictEqual(t.publicUrl, 'https://fake-hide-1.trycloudflare.com');
      const spawned = calls.slice(before);
      assert.strictEqual(spawned.length, 1);
      assert.strictEqual(spawned[0].opts.windowsHide, true);
    } finally {
      t.stop();
    }
  });

  test('serve runner CLI is spawned with windowsHide', async () => {
    const tmp = await mkdtemp(path.join(tmpdir(), 'rune-winhide-'));
    try {
      const before = calls.length;
      const runner = createRunner({
        name: 'custom',
        command: process.execPath,
        args: ['-e', 'process.stdin.resume(); process.stdin.on("end", () => console.log("ok"))'],
        workRoot: tmp,
      });
      const res = await runner.run('hello');
      assert.strictEqual(res.ok, true);
      const spawned = calls.slice(before);
      assert.strictEqual(spawned.length, 1);
      assert.strictEqual(spawned[0].opts.windowsHide, true);
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  test('every compiler spawn/exec passes windowsHide', async () => {
    const files = [];
    const walk = async (dir) => {
      for (const e of await readdir(dir, { withFileTypes: true })) {
        const full = path.join(dir, e.name);
        if (e.isDirectory()) {
          if (e.name !== '__tests__' && e.name !== 'node_modules') await walk(full);
        } else if (/\.(js|mjs|cjs)$/.test(e.name)) files.push(full);
      }
    };
    await walk(COMPILER);
    const missing = [];
    const callRe = /(?<![.\w])(?:spawn|spawnSync|execFile|execFileSync|execSync|exec)\s*\(/g;
    for (const file of files) {
      const src = await readFile(file, 'utf-8');
      if (!/child_process/.test(src)) continue;
      for (const m of src.matchAll(callRe)) {
        // Grab the call's argument text up to its matching close paren.
        let depth = 0;
        let i = m.index + m[0].length - 1;
        const start = i;
        for (; i < src.length; i++) {
          if (src[i] === '(') depth++;
          else if (src[i] === ')' && --depth === 0) break;
        }
        const call = src.slice(start, i + 1);
        const line = src.slice(0, m.index).split('\n').length;
        // `run(...)` wrappers in setup.js pass options through; regex literals use .exec( too.
        if (/regex|pattern/i.test(src.split('\n')[line - 1])) continue;
        // update.js calls an injected `exec` whose default (defaultExec) sets windowsHide.
        if (path.basename(file) === 'update.js' && /await exec\(/.test(src.split('\n')[line - 1])) continue;
        if (!/windowsHide:\s*true/.test(call) && !/\{\s*\.\.\.opts\b/.test(call))
          missing.push(`${path.relative(COMPILER, file)}:${line}`);
      }
    }
    assert.match(
      await readFile(path.join(COMPILER, 'commands', 'update.js'), 'utf-8'),
      /execFile\(cmd, argv, \{ windowsHide: true \}/,
    );
    assert.deepStrictEqual(missing, [], `child processes without windowsHide: ${missing.join(', ')}`);
  });
});
