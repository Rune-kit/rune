// Behavior tests for the PostToolUse edit hooks (typecheck, auto-format).
// They used to read only process.env.CLAUDE_TOOL_INPUT, so on runtimes that send the
// payload on stdin they never saw a file path and did nothing. These tests pipe a real
// payload on stdin and use fake local tool binaries, so they need no TypeScript/Prettier.

import assert from 'node:assert';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const HOOKS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'hooks');
const IS_WIN = process.platform === 'win32';

/** Write a fake CLI into <root>/node_modules/.bin/<name> that runs `body` (JS) with Node. */
function fakeBin(root, name, body) {
  const dir = path.join(root, 'node_modules', '.bin');
  mkdirSync(dir, { recursive: true });
  const script = path.join(dir, `${name}.js`);
  writeFileSync(script, body);
  if (IS_WIN) {
    writeFileSync(path.join(dir, `${name}.cmd`), `@"${process.execPath}" "${script}" %*\r\n`);
  } else {
    const bin = path.join(dir, name);
    writeFileSync(bin, `#!/bin/sh\nexec "${process.execPath}" "${script}" "$@"\n`);
    chmodSync(bin, 0o755);
  }
}

function runHook(hook, { stdin = '', env = {}, cwd } = {}) {
  const res = spawnSync(process.execPath, [path.join(HOOKS, hook, 'index.cjs')], {
    input: stdin,
    cwd,
    env: { ...process.env, CLAUDE_TOOL_INPUT: '', ...env },
    encoding: 'utf-8',
    timeout: 30_000,
  });
  return { code: res.status, out: res.stdout.trim(), err: res.stderr };
}

function tsProject() {
  const root = mkdtempSync(path.join(os.tmpdir(), 'rune-tc-'));
  writeFileSync(path.join(root, 'tsconfig.json'), '{}');
  mkdirSync(path.join(root, 'src'));
  writeFileSync(path.join(root, 'src', 'a.ts'), 'const n: number = "x";\n');
  writeFileSync(path.join(root, 'src', 'b.ts'), 'export {};\n');
  // Fake tsc: one error in a.ts, one in b.ts, exit 2 — the shape real tsc prints with --pretty false.
  fakeBin(
    root,
    'tsc',
    `console.log("src/a.ts(1,7): error TS2322: Type 'string' is not assignable to type 'number'.");
console.log("src/b.ts(1,1): error TS1208: Cannot compile b.ts.");
process.exit(2);`,
  );
  return root;
}

describe('typecheck hook', () => {
  test('stdin payload (Claude/Grok shape) → errors returned as additionalContext, edited file first', () => {
    const root = tsProject();
    const file = path.join(root, 'src', 'a.ts');
    const r = runHook('typecheck', { stdin: JSON.stringify({ tool_name: 'Edit', tool_input: { file_path: file } }) });
    assert.strictEqual(r.code, 0);
    const ctx = JSON.parse(r.out).hookSpecificOutput;
    assert.strictEqual(ctx.hookEventName, 'PostToolUse');
    assert.match(ctx.additionalContext, /tsc: 1 error\(s\) in a\.ts, 1 elsewhere/);
    const lines = ctx.additionalContext.split('\n');
    assert.match(lines[1], /a\.ts\(1,7\): error TS2322/);
  });

  test('Codex apply_patch payload: file paths come from the patch, relative to cwd', () => {
    const root = tsProject();
    const patch = '*** Begin Patch\n*** Update File: src/b.ts\n@@\n-export {};\n+export {}; \n*** End Patch';
    const r = runHook('typecheck', {
      stdin: JSON.stringify({ tool_name: 'apply_patch', cwd: root, tool_input: { command: patch } }),
    });
    assert.match(JSON.parse(r.out).hookSpecificOutput.additionalContext, /1 error\(s\) in b\.ts/);
  });

  test('legacy CLAUDE_TOOL_INPUT still works when stdin is empty', () => {
    const root = tsProject();
    const r = runHook('typecheck', {
      env: { CLAUDE_TOOL_INPUT: JSON.stringify({ file_path: path.join(root, 'src', 'a.ts') }) },
    });
    assert.match(r.out, /error TS2322/);
  });

  test('non-TS/py/go file → silent; no local tsc → silent (never downloads)', () => {
    const root = tsProject();
    assert.strictEqual(
      runHook('typecheck', { stdin: JSON.stringify({ tool_input: { file_path: path.join(root, 'README.md') } }) }).out,
      '',
    );
    const bare = mkdtempSync(path.join(os.tmpdir(), 'rune-tc-bare-'));
    writeFileSync(path.join(bare, 'tsconfig.json'), '{}');
    writeFileSync(path.join(bare, 'x.ts'), 'let a: number = "b";\n');
    assert.strictEqual(
      runHook('typecheck', { stdin: JSON.stringify({ tool_input: { file_path: path.join(bare, 'x.ts') } }) }).out,
      '',
    );
  });

  test('clean project → silent', () => {
    const root = tsProject();
    fakeBin(root, 'tsc', 'process.exit(0);');
    assert.strictEqual(
      runHook('typecheck', { stdin: JSON.stringify({ tool_input: { file_path: path.join(root, 'src', 'a.ts') } }) })
        .out,
      '',
    );
  });
});

describe('auto-format hook', () => {
  function project({ configured }) {
    const root = mkdtempSync(path.join(os.tmpdir(), 'rune-fmt-'));
    if (configured) writeFileSync(path.join(root, '.prettierrc'), '{}');
    writeFileSync(path.join(root, 'a.js'), 'const   x=1\n');
    // Fake prettier: `--write <file>` rewrites the file so the test can see it ran.
    fakeBin(
      root,
      'prettier',
      `const f = process.argv[process.argv.indexOf('--write') + 1].replace(/^"|"$/g, '');
require('fs').writeFileSync(f, 'const x = 1;\\n');`,
    );
    return root;
  }

  test('stdin payload + local prettier + prettier config → file formatted', () => {
    const root = project({ configured: true });
    const file = path.join(root, 'a.js');
    const r = runHook('auto-format', {
      stdin: JSON.stringify({ tool_name: 'Write', tool_input: { file_path: file } }),
    });
    assert.strictEqual(r.code, 0);
    assert.strictEqual(readFileSync(file, 'utf-8'), 'const x = 1;\n');
  });

  test('a project without a Prettier config is never reformatted', () => {
    const root = project({ configured: false });
    const file = path.join(root, 'a.js');
    runHook('auto-format', { stdin: JSON.stringify({ tool_name: 'Write', tool_input: { file_path: file } }) });
    assert.strictEqual(readFileSync(file, 'utf-8'), 'const   x=1\n');
  });
});
