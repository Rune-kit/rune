// Tests for symbol-hits: phase slice (generated for the phase commit).

import assert from 'node:assert';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';

const require = createRequire(import.meta.url);
const { resolveInsideProject } = require('../../hooks/lib/project-path.cjs');
const { isSearchTool, toolResponseText, parseHitLines, parseSearchHits } = require('../../hooks/lib/search-hits.cjs');

const tmpDirs = [];
function tmpDir() {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'rune-symbol-hits-'));
  tmpDirs.push(dir);
  return dir;
}
function project(files = {}) {
  const root = tmpDir();
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(root, rel);
    mkdirSync(path.dirname(abs), { recursive: true });
    writeFileSync(abs, content);
  }
  return realpathSync.native ? realpathSync.native(root) : realpathSync(root);
}
const fwd = (p) => p.replace(/\\/g, '/');

after(() => {
  for (const dir of tmpDirs) rmSync(dir, { recursive: true, force: true });
});

describe('project-path', () => {
  test('resolves a file inside the project to an absolute forward-slash path', () => {
    const root = project({ 'src/a.js': 'const a = 1;\n' });
    const got = resolveInsideProject(path.join(root, 'src', 'a.js'), root);
    assert.strictEqual(got, fwd(path.join(root, 'src', 'a.js')));
    assert.ok(path.isAbsolute(got));
  });

  test('resolves a relative path against the project root', () => {
    const root = project({ 'src/a.js': '' });
    assert.strictEqual(resolveInsideProject('src/a.js', root), fwd(path.join(root, 'src', 'a.js')));
  });

  test('rejects a file outside the project', () => {
    const root = project({ 'a.js': '' });
    const outside = path.join(tmpDir(), 'x.js');
    writeFileSync(outside, '');
    assert.strictEqual(resolveInsideProject(outside, root), null);
  });

  test('rejects a missing file', () => {
    const root = project();
    assert.strictEqual(resolveInsideProject('src/nope.js', root), null);
  });

  test('rejects a directory', () => {
    const root = project({ 'src/a.js': '' });
    assert.strictEqual(resolveInsideProject('src', root), null);
  });

  test('rejects a sibling directory that shares the project prefix', () => {
    const parent = tmpDir();
    const root = path.join(parent, 'proj');
    const evil = path.join(parent, 'proj-evil');
    mkdirSync(root, { recursive: true });
    mkdirSync(evil, { recursive: true });
    writeFileSync(path.join(evil, 'x.js'), '');
    assert.strictEqual(resolveInsideProject(path.join(evil, 'x.js'), root), null);
  });

  test('accepts a case-variant path on Windows', (t) => {
    if (process.platform !== 'win32') return t.skip('case-insensitive paths are windows-only');
    const root = project({ 'src/a.js': '' });
    assert.ok(resolveInsideProject(path.join(root, 'src', 'a.js').toUpperCase(), root.toUpperCase()));
  });

  test('rejects drive-relative paths', (t) => {
    if (process.platform !== 'win32') return t.skip('windows-only');
    const root = project({ 'a.js': '' });
    assert.strictEqual(resolveInsideProject('C:a.js', root), null);
  });

  test('rejects a symlink escaping the project', (t) => {
    const root = project();
    const outside = path.join(tmpDir(), 'secret.js');
    writeFileSync(outside, '');
    try {
      symlinkSync(outside, path.join(root, 'link.js'));
    } catch {
      t.skip('symlinks not permitted on this platform');
      return;
    }
    assert.strictEqual(resolveInsideProject('link.js', root), null);
  });

  test('rejects a junction escaping the project', (t) => {
    if (process.platform !== 'win32') return t.skip('junction is windows-only');
    const root = project();
    const outside = tmpDir();
    writeFileSync(path.join(outside, 'secret.js'), '');
    try {
      symlinkSync(outside, path.join(root, 'link'), 'junction');
    } catch {
      return t.skip('junction not permitted');
    }
    assert.strictEqual(resolveInsideProject('link/secret.js', root), null);
  });
});
describe('isSearchTool', () => {
  test('Grep tool and shell commands with rg/grep are searches', () => {
    assert.strictEqual(isSearchTool('Grep', { pattern: 'x' }), true);
    assert.strictEqual(isSearchTool('Bash', { command: 'rg -n x src' }), true);
    assert.strictEqual(isSearchTool('run_terminal_command', { command: 'grep -rn x .' }), true);
  });
  test('other tools and non-search shell commands are not', () => {
    assert.strictEqual(isSearchTool('Read', { file_path: 'a' }), false);
    assert.strictEqual(isSearchTool('Bash', { command: 'npm test' }), false);
    assert.strictEqual(isSearchTool('', {}), false);
  });
});
describe('response text', () => {
  test('string response is the text', () => {
    assert.deepStrictEqual(toolResponseText('a:1:x'), { text: 'a:1:x', truncated: false });
  });
  test('stdout object', () => {
    assert.deepStrictEqual(toolResponseText({ stdout: 'hi' }), { text: 'hi', truncated: false });
  });
  test('content array of text parts', () => {
    const r = toolResponseText({ content: [{ type: 'text', text: 'a:1:x' }, { type: 'image' }] });
    assert.strictEqual(r.text, 'a:1:x');
  });
  test('Grok toolResult alias', () => {
    assert.deepStrictEqual(toolResponseText({ toolResult: { stdout: 'via-alias' } }), {
      text: 'via-alias',
      truncated: false,
    });
  });
  test('empty stdout does not shadow another field', () => {
    assert.deepStrictEqual(toolResponseText({ stdout: '', output: 'real text' }), {
      text: 'real text',
      truncated: false,
    });
  });
  test('an interrupted response is treated as truncated', () => {
    assert.strictEqual(toolResponseText({ stdout: 'src/a.js:3:x', interrupted: true }).truncated, true);
  });
  test('truncated flag wins over text', () => {
    assert.deepStrictEqual(toolResponseText('partial', true), { text: '', truncated: true });
  });
  test('truncated field on the response object', () => {
    assert.strictEqual(toolResponseText({ stdout: 'x', truncated: true }).truncated, true);
  });
  test('empty and unknown payloads are null', () => {
    assert.strictEqual(toolResponseText(''), null);
    assert.strictEqual(toolResponseText({ nope: 1 }), null);
    assert.strictEqual(toolResponseText(null), null);
  });
});
describe('line records', () => {
  const root = project({ 'src/a.js': 'x\n'.repeat(20), 'src/b.js': 'y\n'.repeat(20) });

  test('parses path:line:content', () => {
    assert.deepStrictEqual(parseHitLines('src/a.js:3:const x = 1;', { projectRoot: root }), [
      { file: fwd(path.join(root, 'src/a.js')), line: 3 },
    ]);
  });

  test('parses a Windows drive path without eating C:', (t) => {
    if (process.platform !== 'win32') return t.skip('windows-only record shape');
    const abs = path.join(root, 'src', 'a.js');
    assert.deepStrictEqual(parseHitLines(`${abs}:7:foo()`, { projectRoot: root }), [{ file: fwd(abs), line: 7 }]);
  });

  test('drops context lines (dash separator)', () => {
    assert.deepStrictEqual(parseHitLines('src/a.js-4-context text', { projectRoot: root }), []);
  });

  test('accepts a column field', () => {
    assert.deepStrictEqual(parseHitLines('src/a.js:5:9:code', { projectRoot: root }), [
      { file: fwd(path.join(root, 'src/a.js')), line: 5 },
    ]);
  });

  test('strips ANSI colors and accepts lone CR line endings', () => {
    const text = '\x1b[31msrc/a.js\x1b[0m:3:x\r' + 'src/a.js:4:y';
    assert.deepStrictEqual(
      parseHitLines(text, { projectRoot: root }).map((h) => h.line),
      [3, 4],
    );
  });

  test('prefers the longest resolvable path when a filename contains :digits', (t) => {
    if (process.platform === 'win32') return t.skip('colon in filenames is POSIX-only');
    const posixRoot = project({ 'src/a:12.js': 'x\n'.repeat(20) });
    assert.deepStrictEqual(parseHitLines('src/a:12.js:3:x', { projectRoot: posixRoot }), [
      { file: fwd(path.join(posixRoot, 'src/a:12.js')), line: 3 },
    ]);
  });

  test('a UNC path is skipped without mangling and never becomes a hit', () => {
    assert.deepStrictEqual(parseHitLines('\\\\server\\share\\a.js:9:x', { projectRoot: root }), []);
    assert.strictEqual(resolveInsideProject('\\\\server\\share\\a.js', root), null);
  });

  test('drops hits outside the project', () => {
    const outside = path.join(tmpDir(), 'o.js');
    writeFileSync(outside, '');
    assert.deepStrictEqual(parseHitLines(`${fwd(outside)}:3:x`, { projectRoot: root }), []);
  });

  test('ignores binary notices, separators and rg errors', () => {
    const text = ['Binary file src/a.js matches', '--', 'rg: src/a.js: Permission denied', ''].join('\n');
    assert.deepStrictEqual(parseHitLines(text, { projectRoot: root }), []);
  });

  test('a bare filename without line numbers is not a hit', () => {
    assert.deepStrictEqual(parseHitLines('src/a.js', { projectRoot: root }), []);
  });
});
describe('heading blocks', () => {
  const root = project({ 'src/a.js': 'x\n'.repeat(20) });

  test('a bare path followed by line records groups hits under it', () => {
    const got = parseHitLines('src/a.js\n3:foo\n4:bar', { projectRoot: root });
    assert.deepStrictEqual(got, [
      { file: fwd(path.join(root, 'src/a.js')), line: 3 },
      { file: fwd(path.join(root, 'src/a.js')), line: 4 },
    ]);
  });

  test('context-only block yields nothing', () => {
    assert.deepStrictEqual(parseHitLines('src/a.js\n3-context', { projectRoot: root }), []);
  });

  test('a separator resets the heading', () => {
    assert.deepStrictEqual(parseHitLines('src/a.js\n3:foo\n--\n9:orphan', { projectRoot: root }), [
      { file: fwd(path.join(root, 'src/a.js')), line: 3 },
    ]);
  });
});
describe('dedupe and caps', () => {
  const root = project({ 'src/a.js': 'x\n'.repeat(200) });

  test('dedupes file:line', () => {
    assert.strictEqual(parseHitLines('src/a.js:3:x\nsrc/a.js:3:x', { projectRoot: root }).length, 1);
  });

  test('caps at 50 hits', () => {
    const text = Array.from({ length: 60 }, (_, i) => `src/a.js:${i + 1}:x`).join('\n');
    assert.strictEqual(parseHitLines(text, { projectRoot: root }).length, 50);
  });
});
describe('parseSearchHits', () => {
  const root = project({ 'src/a.js': 'x\n'.repeat(20) });
  const event = (over = {}) => ({
    tool_name: 'Bash',
    tool_input: { command: 'rg -n foo src' },
    tool_response: { stdout: 'src/a.js:3:foo' },
    ...over,
  });

  test('non-search tool → null', () => {
    assert.strictEqual(
      parseSearchHits(event({ tool_name: 'Read', tool_input: { file_path: 'a' } }), { projectRoot: root }),
      null,
    );
  });
  test('Grep tool content response → hits', () => {
    const e = event({
      tool_name: 'Grep',
      tool_input: { pattern: 'foo' },
      tool_response: { content: 'src/a.js:3:foo' },
    });
    assert.strictEqual(parseSearchHits(e, { projectRoot: root }).length, 1);
  });
  test('shell command array is detected', () => {
    const e = event({ tool_input: { command: ['rg', '-n', 'foo', 'src'] } });
    assert.strictEqual(parseSearchHits(e, { projectRoot: root }).length, 1);
  });
  test('non-search shell command → null', () => {
    assert.strictEqual(parseSearchHits(event({ tool_input: { command: 'npm test' } }), { projectRoot: root }), null);
  });
  test('heading blocks are trusted only when line numbers were requested', () => {
    const headingOut = 'src/a.js\n3:foo';
    const base = { tool_name: 'Bash', tool_response: { stdout: headingOut } };
    assert.strictEqual(
      parseSearchHits({ ...base, tool_input: { command: 'rg foo src' } }, { projectRoot: root }),
      null,
    );
    assert.strictEqual(
      parseSearchHits({ ...base, tool_input: { command: 'rg -n foo src' } }, { projectRoot: root }).length,
      1,
    );
    assert.strictEqual(
      parseSearchHits(
        { ...base, tool_name: 'Grep', tool_input: { pattern: 'foo' }, tool_response: { content: headingOut } },
        { projectRoot: root },
      ).length,
      1,
    );
  });

  test('truncated event → null', () => {
    assert.strictEqual(parseSearchHits(event({ tool_response_truncated: true }), { projectRoot: root }), null);
  });
  test('oversized text is treated as truncated → null', () => {
    const big = `src/a.js:3:${'x'.repeat(300 * 1024)}`;
    assert.strictEqual(parseSearchHits(event({ tool_response: big }), { projectRoot: root }), null);
  });
  test('empty output → null', () => {
    assert.strictEqual(parseSearchHits(event({ tool_response: { stdout: '' } }), { projectRoot: root }), null);
  });
});
describe('fixtures: real host shapes', () => {
  const root = project({ 'src/a.js': 'x\n'.repeat(20) });
  const abs = fwd(path.join(root, 'src/a.js'));

  test('Claude Grep content-mode object', () => {
    const e = {
      hook_event_name: 'PostToolUse',
      tool_name: 'Grep',
      tool_input: { pattern: 'foo', output_mode: 'content' },
      tool_response: { content: `src/a.js:3:foo()` },
    };
    assert.deepStrictEqual(parseSearchHits(e, { projectRoot: root }), [{ file: abs, line: 3 }]);
  });

  test('Claude Bash stdout object', () => {
    const e = {
      tool_name: 'Bash',
      tool_input: { command: 'grep -n foo src/a.js' },
      tool_response: { stdout: 'src/a.js:4:foo' },
    };
    assert.deepStrictEqual(parseSearchHits(e, { projectRoot: root }), [{ file: abs, line: 4 }]);
  });

  test('Grok run_terminal_command + toolResult alias', () => {
    const e = {
      tool_name: 'run_terminal_command',
      tool_input: { command: 'rg foo src' },
      tool_response: { toolResult: { stdout: 'src/a.js:5:foo' } },
    };
    assert.deepStrictEqual(parseSearchHits(e, { projectRoot: root }), [{ file: abs, line: 5 }]);
  });

  test('Grok oversized string with truncation flag → null', () => {
    const e = {
      tool_name: 'run_terminal_command',
      tool_input: { command: 'rg foo src' },
      tool_response: `src/a.js:3:x\n${'x'.repeat(100 * 1024)}`,
      tool_response_truncated: true,
    };
    assert.strictEqual(parseSearchHits(e, { projectRoot: root }), null);
  });
});
