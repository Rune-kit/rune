// Tests for symbol-hits (phases 1-4): hit parser, project path guard, scope
// resolver, orchestrator, hook entry and gold set.
// The hook never owns the tool output, so "passthrough" here means "emit nothing",
// and every malformed/truncated/out-of-project input must resolve to no hit.

import assert from 'node:assert';
import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { resolveInsideProject } = require('../../hooks/lib/project-path.cjs');
const { isSearchTool, toolResponseText, parseHitLines, parseSearchHits } = require('../../hooks/lib/search-hits.cjs');
const {
  maskSource,
  buildOutline,
  resolveEnclosing,
  createOutlineCache,
} = require('../../hooks/lib/symbol-outline.cjs');
const { annotate, formatBlock } = require('../../hooks/lib/symbol-hits.cjs');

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

describe('maskSource', () => {
  test('blanks strings and comments while keeping length and newlines', () => {
    const src = "const a = '}'; // {\nconst b = `{`;\n";
    const masked = maskSource(src);
    assert.strictEqual(masked.length, src.length);
    assert.strictEqual((masked.match(/\n/g) || []).length, (src.match(/\n/g) || []).length);
    assert.ok(!masked.includes('}'), masked);
    assert.ok(!masked.includes('{'), masked);
    assert.ok(masked.includes('const a ='), masked);
  });

  test('blanks a block comment across lines', () => {
    const src = '/* {\n } */\nfunction f() {}';
    const masked = maskSource(src);
    assert.strictEqual(masked.length, src.length);
    assert.strictEqual(masked.split('\n').length, src.split('\n').length);
    assert.strictEqual(masked.split('\n')[0].trim(), '');
  });

  test('blanks a regex literal but keeps division', () => {
    const masked = maskSource('const r = /\\{/; const d = a / b;');
    assert.ok(!masked.includes('{'), masked);
    assert.ok(masked.includes('a / b'), masked);
  });
});

describe('buildOutline', () => {
  test('nested functions get exact ranges and a parent link', () => {
    const src = ['function outer() {', '  function inner() {', '    return 1;', '  }', '}'].join('\n');
    const outline = buildOutline(src);
    const outer = outline.find((d) => d.name === 'outer');
    const inner = outline.find((d) => d.name === 'inner');
    assert.deepStrictEqual([outer.start, outer.end], [1, 5]);
    assert.deepStrictEqual([inner.start, inner.end], [2, 4]);
    assert.strictEqual(outline[inner.parent].name, 'outer');
  });

  test('class and method nest', () => {
    const src = ['class Foo {', '  bar() {', '    const x = 1;', '  }', '}'].join('\n');
    const outline = buildOutline(src);
    const bar = outline.find((d) => d.name === 'bar');
    assert.deepStrictEqual([bar.start, bar.end], [2, 4]);
    assert.strictEqual(outline[bar.parent].name, 'Foo');
  });

  test('arrow functions and class-field arrows', () => {
    const src = [
      'const f = (x) => {',
      '  return x;',
      '};',
      'class A {',
      '  handler = () => {',
      '    return 1;',
      '  };',
      '}',
    ].join('\n');
    const outline = buildOutline(src);
    const f = outline.find((d) => d.name === 'f');
    assert.deepStrictEqual([f.start, f.end], [1, 3]);
    const handler = outline.find((d) => d.name === 'handler');
    assert.deepStrictEqual([handler.start, handler.end], [5, 7]);
    assert.strictEqual(outline[handler.parent].name, 'A');
  });

  test('template literals and braces in comments do not close a function early', () => {
    const src = ['function t() {', '  const s = `{ not a brace`;', '  // }', '  return s;', '}'].join('\n');
    const t = buildOutline(src).find((d) => d.name === 't');
    assert.deepStrictEqual([t.start, t.end], [1, 5]);
  });

  test('a TS method with a return type is a definition', () => {
    const src = ['class Z {', '  async find(n: string): Promise<string | null> {', '    return n;', '  }', '}'].join(
      '\n',
    );
    const find = buildOutline(src).find((d) => d.name === 'find');
    assert.deepStrictEqual([find.start, find.end], [2, 4]);
  });

  test('a getter and a setter of the same name stay two identities', () => {
    const src = [
      'class Z {',
      '  get count(): number {',
      '    return 1;',
      '  }',
      '  set count(n: number) {',
      '  }',
      '}',
    ].join('\n');
    const counts = buildOutline(src).filter((d) => d.name === 'count');
    assert.strictEqual(counts.length, 2);
    assert.deepStrictEqual(
      counts.map((d) => `${d.start}-${d.end}`),
      ['2-4', '5-6'],
    );
  });

  test('a blank line before a method does not shift its start', () => {
    const src = ['class A {', '  foo() {', '  }', '', '  bar() {', '  }', '}'].join('\n');
    const bar = buildOutline(src).find((d) => d.name === 'bar');
    assert.deepStrictEqual([bar.start, bar.end], [5, 6]);
  });

  test('three overloads of the same name stay three identities', () => {
    const src = [
      'function getPet(id) { return id; }',
      'function getPet(name) { return name; }',
      'function getPet(a, b) { return a + b; }',
    ].join('\n');
    const pets = buildOutline(src).filter((d) => d.name === 'getPet');
    assert.strictEqual(pets.length, 3);
    assert.strictEqual(new Set(pets.map((d) => d.start)).size, 3);
  });

  test('a TS overload signature is not a definition', () => {
    const src = [
      'function f(a: string): void;',
      'function f(a: number): void;',
      'function f(a: any) { return a; }',
    ].join('\n');
    const fs = buildOutline(src).filter((d) => d.name === 'f');
    assert.strictEqual(fs.length, 1);
    assert.deepStrictEqual([fs[0].start, fs[0].end], [3, 3]);
  });
});

describe('resolveEnclosing', () => {
  test('innermost wins and is qualified', () => {
    const src = ['function outer() {', '  function inner() {', '    return 1;', '  }', '}'].join('\n');
    const got = resolveEnclosing(buildOutline(src), 3);
    assert.strictEqual(got.qualified, 'outer::inner');
    assert.deepStrictEqual([got.start, got.end], [2, 4]);
  });

  test('a line between definitions resolves to nothing', () => {
    const src = ['function a() {', '}', 'const x = 1;', 'function b() {', '}'].join('\n');
    assert.strictEqual(resolveEnclosing(buildOutline(src), 3), null);
  });

  test('equal-depth overlapping ranges abstain', () => {
    const outline = [
      { name: 'a', kind: 'function', start: 1, end: 10, parent: null },
      { name: 'b', kind: 'function', start: 5, end: 15, parent: null },
    ];
    assert.strictEqual(resolveEnclosing(outline, 7), null);
  });

  test('a hit on a module-level import is null', () => {
    const outline = buildOutline("import x from 'y';\nfunction f() {}\n");
    assert.strictEqual(resolveEnclosing(outline, 1), null);
  });
});

describe('outline cache', () => {
  test('caches by mtime+size and reparses after a change', () => {
    const root = project({ 'src/a.js': 'function a() {\n  return 1;\n}\n' });
    const file = path.join(root, 'src', 'a.js');
    const cache = createOutlineCache({ projectRoot: root });
    const first = cache.get(file);
    assert.strictEqual(first.length, 1);
    assert.strictEqual(cache.get(file), first);

    writeFileSync(file, 'function a() {\n}\nfunction b() {\n}\n');
    utimesSync(file, new Date(), new Date(Date.now() + 5000));
    const second = cache.get(file);
    assert.notStrictEqual(second, first);
    assert.strictEqual(second.length, 2);
  });

  test('rejects outside, missing, oversized and minified files', () => {
    const root = project({
      'big.js': 'const a = 1;\n'.repeat(90_000),
      'min.js': `const a = ${'x'.repeat(6000)};\n`,
      'a.py': 'def foo():\n    pass\n',
      'notes.md': '# function fake() {\n',
    });
    const outside = path.join(tmpDir(), 'o.js');
    writeFileSync(outside, 'function o() {}\n');
    const cache = createOutlineCache({ projectRoot: root });
    assert.strictEqual(cache.get(outside), null);
    assert.strictEqual(cache.get(path.join(root, 'nope.js')), null);
    assert.strictEqual(cache.get(path.join(root, 'big.js')), null);
    assert.strictEqual(cache.get(path.join(root, 'min.js')), null);
    assert.strictEqual(cache.get(path.join(root, 'a.py')), null, 'non-JS/TS extension must be ignored');
    assert.strictEqual(cache.get(path.join(root, 'notes.md')), null, 'markdown must be ignored');
  });
});

describe('formatBlock', () => {
  const entry = (i, over = {}) => ({ file: `src/f${i}.js`, start: 10, end: 20, name: `fn${i}`, hits: [12], ...over });

  test('formats a header and one line per symbol', () => {
    const lines = formatBlock([entry(1), entry(2)]).split('\n');
    assert.match(lines[0], /^\[symbols\] definitions enclosing/);
    assert.strictEqual(lines[1], 'src/f1.js:10-20 fn1 <- 12');
    assert.strictEqual(lines[2], 'src/f2.js:10-20 fn2 <- 12');
  });

  test('caps lines and appends a more marker', () => {
    const lines = formatBlock(Array.from({ length: 12 }, (_, i) => entry(i))).split('\n');
    assert.strictEqual(lines.length, 1 + 8 + 1);
    assert.match(lines.at(-1), /… \+4 more/);
  });

  test('caps characters', () => {
    const text = formatBlock([entry(1, { name: 'x'.repeat(3000) })], { maxChars: 100 });
    assert.ok(text.length <= 100, String(text.length));
  });

  test('caps the hit list', () => {
    const text = formatBlock([entry(1, { hits: Array.from({ length: 14 }, (_, i) => i + 1) })]);
    assert.match(text, /<- 1,2,3,4,5,6,7,8,9,10,\+4/);
  });

  test('empty → null', () => {
    assert.strictEqual(formatBlock([]), null);
  });
});

describe('annotate', () => {
  const nested = ['function outer() {', '  function inner() {', '    return 1;', '  }', '}'].join('\n');

  test('annotates grep hits with their enclosing symbols', () => {
    const root = project({ 'src/a.js': nested });
    const event = {
      tool_name: 'Bash',
      tool_input: { command: 'rg foo src' },
      tool_response: { stdout: 'src/a.js:3:foo' },
    };
    const text = annotate(event, { projectRoot: root });
    assert.match(text, /^\[symbols\]/);
    assert.match(text, /src\/a\.js:2-4 outer::inner <- 3/);
  });

  test('no hits, truncated payload and outside paths → null', () => {
    const root = project({ 'src/a.js': nested });
    const base = { tool_name: 'Bash', tool_input: { command: 'rg foo src' } };
    assert.strictEqual(annotate({ ...base, tool_response: { stdout: '' } }, { projectRoot: root }), null);
    assert.strictEqual(
      annotate({ ...base, tool_response: 'src/a.js:3:x', tool_response_truncated: true }, { projectRoot: root }),
      null,
    );
    const outside = path.join(tmpDir(), 'o.js');
    writeFileSync(outside, nested);
    assert.strictEqual(annotate({ ...base, tool_response: { stdout: `${outside}:3:x` } }, { projectRoot: root }), null);
  });

  test('deadline stops new files but keeps what already resolved', () => {
    const root = project({ 'src/a.js': 'function a() {\n}\n', 'src/b.js': 'function b() {\n}\n' });
    const times = [0, 0, 10_000];
    let i = 0;
    const now = () => times[Math.min(i++, times.length - 1)];
    const event = {
      tool_name: 'Bash',
      tool_input: { command: 'rg x' },
      tool_response: { stdout: 'src/a.js:1:x\nsrc/b.js:1:x' },
    };
    const text = annotate(event, { projectRoot: root, now });
    assert.match(text, /src\/a\.js:1-2 a <- 1/);
    assert.ok(!text.includes('src/b.js'), text);
  });
});

describe('hook entry', () => {
  const HOOK_ENTRY = path.join(
    path.dirname(fileURLToPath(import.meta.url)),
    '..',
    '..',
    'hooks',
    'symbol-hits',
    'index.cjs',
  );

  function runEntry({ stdin = '', cwd, env = {} }) {
    const res = spawnSync(process.execPath, [HOOK_ENTRY], {
      input: stdin,
      cwd,
      env: { ...process.env, ...env },
      encoding: 'utf-8',
      timeout: 30_000,
    });
    return { code: res.status, out: res.stdout.trim(), err: res.stderr };
  }

  const event = () => ({
    hook_event_name: 'PostToolUse',
    tool_name: 'Bash',
    tool_input: { command: 'rg foo src' },
    tool_response: { stdout: 'src/a.js:2:foo' },
  });

  test('emits exactly one envelope line', () => {
    const root = project({ 'src/a.js': 'function a() {\n  return 1;\n}\n' });
    const r = runEntry({ stdin: JSON.stringify(event()), cwd: root });
    assert.strictEqual(r.code, 0);
    const lines = r.out.split('\n');
    assert.strictEqual(lines.length, 1);
    const parsed = JSON.parse(lines[0]);
    assert.strictEqual(parsed.hookSpecificOutput.hookEventName, 'PostToolUse');
    assert.match(parsed.hookSpecificOutput.additionalContext, /src\/a\.js:1-3 a <- 2/);
    assert.strictEqual(r.err, '', 'the hook must never write to stderr');
  });

  test('caps the annotation at 8 symbol lines', () => {
    const src = Array.from({ length: 12 }, (_, i) => `function f${i}() {\n}\n`).join('');
    const root = project({ 'src/a.js': src });
    const stdout = Array.from({ length: 12 }, (_, i) => `src/a.js:${i * 2 + 1}:x`).join('\n');
    const r = runEntry({
      stdin: JSON.stringify({
        hook_event_name: 'PostToolUse',
        tool_name: 'Bash',
        tool_input: { command: 'rg x' },
        tool_response: { stdout },
      }),
      cwd: root,
    });
    const lines = JSON.parse(r.out).hookSpecificOutput.additionalContext.split('\n');
    assert.strictEqual(lines.length, 1 + 8 + 1);
    assert.match(lines.at(-1), /… \+4 more/);
  });

  test('disabled, malformed, wrong event, truncated and no-symbol paths stay silent', () => {
    const root = project({ 'src/a.js': 'function a() {\n}\n' });
    const cases = [
      { stdin: JSON.stringify(event()), env: { SYMBOL_HITS_DISABLE: '1' } },
      { stdin: 'not json' },
      { stdin: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash' }) },
      { stdin: JSON.stringify({ ...event(), tool_response_truncated: true }) },
      { stdin: JSON.stringify({ ...event(), tool_response: { stdout: 'src/a.js:1:x' } }), cwd: project({}) },
    ];
    for (const c of cases) {
      const r = runEntry({ cwd: root, ...c });
      assert.strictEqual(r.code, 0, JSON.stringify(c));
      assert.strictEqual(r.out, '', JSON.stringify(c));
    }
  });
});

describe('gold set', () => {
  const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'symbol-hits');
  const manifest = JSON.parse(readFileSync(path.join(dir, 'cases.json'), 'utf-8'));

  const root = project();
  for (const f of manifest.files) {
    const abs = path.join(root, f.path);
    mkdirSync(path.dirname(abs), { recursive: true });
    writeFileSync(abs, readFileSync(path.join(dir, f.fixture), 'utf-8'));
  }

  const same = (a, b) =>
    a === null && b === null ? true : Boolean(a && b && a.start === b.start && a.end === b.end && a.name === b.name);

  const results = manifest.cases.map((c) => {
    const event = {
      tool_name: 'Bash',
      tool_input: { command: 'rg x' },
      tool_response: { stdout: `${c.file}:${c.line}:x` },
    };
    const text = annotate(event, { projectRoot: root });
    let got = null;
    const candidates = text ? text.split('\n').filter((l) => l.startsWith(`${c.file}:`)) : [];
    const line = candidates.find((l) => new RegExp(`<- (?:[\\d,]+,)?${c.line}(?:,|$)`).test(l));
    const m = line ? /^(.+?):(\d+)-(\d+) (\S+) <-/.exec(line) : null;
    if (m) got = { start: Number(m[2]), end: Number(m[3]), name: m[4] };
    return { ...c, got };
  });

  test('gold set is large enough and covers JS and TS', () => {
    assert.ok(manifest.cases.length >= 40, `only ${manifest.cases.length} cases`);
    assert.ok(manifest.cases.filter((c) => c.expect === null).length >= 5, 'needs abstain cases');
    assert.ok(
      manifest.files.some((f) => f.path.endsWith('.ts')),
      'needs a TS fixture',
    );
  });

  test('precision on emitted labels >= 0.95 and annotation rate >= 0.70', () => {
    const emitted = results.filter((r) => r.got !== null);
    const wrong = emitted.filter((r) => !same(r.got, r.expect));
    const positives = results.filter((r) => r.expect !== null);
    const annotated = positives.filter((r) => same(r.got, r.expect));
    const precision = emitted.length ? (emitted.length - wrong.length) / emitted.length : 0;
    const rate = positives.length ? annotated.length / positives.length : 0;

    assert.ok(
      precision >= 0.95,
      `precision ${precision.toFixed(3)}; wrong: ${JSON.stringify(wrong.map((r) => ({ file: r.file, line: r.line, expect: r.expect, got: r.got })))}`,
    );
    assert.ok(rate >= 0.7, `annotation rate ${rate.toFixed(3)} (${annotated.length}/${positives.length})`);
  });
});

describe('regressions from review', () => {
  test('masker survives nested template literals', () => {
    // biome-ignore lint/suspicious/noTemplateCurlyInString: the nested template IS the fixture
    const src = ['function f() {', '  const s = `a ${ `b ${x}` } c`;', '  return s;', '}'].join('\n');
    const f = buildOutline(src).find((d) => d.name === 'f');
    assert.deepStrictEqual([f.start, f.end], [1, 4]);
  });

  test('masker keeps a regex after ) and does not read </tag> as a regex', () => {
    const withRegex = ['function f() {', '  if (x) /}/.test(s);', '  return 1;', '}'].join('\n');
    const f = buildOutline(withRegex).find((d) => d.name === 'f');
    assert.deepStrictEqual([f.start, f.end], [1, 4]);

    const withJsx = ['function C() {', '  return <div>{x}</div>;', '}'].join('\n');
    const c = buildOutline(withJsx).find((d) => d.name === 'C');
    assert.deepStrictEqual([c.start, c.end], [1, 3]);
  });

  test('masker handles escaped quotes', () => {
    const src = ['function f() {', "  const s = 'it\\'s { still a string';", '}'].join('\n');
    const f = buildOutline(src).find((d) => d.name === 'f');
    assert.deepStrictEqual([f.start, f.end], [1, 3]);
  });

  test('a TS return-type object is not the body', () => {
    const src = ['function f(): { x: number } {', '  return { x: 1 };', '}'].join('\n');
    const f = buildOutline(src).find((d) => d.name === 'f');
    assert.deepStrictEqual([f.start, f.end], [1, 3]);
  });

  test('a Promise<{...}> return type is not the body', () => {
    const src = ['class Z {', '  async find(): Promise<{ id: string }> {', '    return null;', '  }', '}'].join('\n');
    const find = buildOutline(src).find((d) => d.name === 'find');
    assert.deepStrictEqual([find.start, find.end], [2, 4]);
  });

  test('an ASI expression arrow does not swallow the next block', () => {
    const src = ['const f = (x) => x + 1', 'if (cond) {', '}'].join('\n');
    const f = buildOutline(src).find((d) => d.name === 'f');
    assert.deepStrictEqual([f.start, f.end], [1, 1]);
  });

  test('generic functions and typed arrows are definitions', () => {
    const src = [
      'function f<T>(x: T) {',
      '  return x;',
      '}',
      'const h = (x: number): string => {',
      '  return String(x);',
      '};',
    ].join('\n');
    const outline = buildOutline(src);
    const f = outline.find((d) => d.name === 'f');
    const h = outline.find((d) => d.name === 'h');
    assert.deepStrictEqual([f.start, f.end], [1, 3]);
    assert.deepStrictEqual([h.start, h.end], [4, 6]);
  });

  test('a hit inside a class but outside every method resolves to the class', () => {
    const outline = buildOutline(['class C {', '  x = 1;', '}'].join('\n'));
    assert.strictEqual(resolveEnclosing(outline, 2).qualified, 'C');
  });

  test('identical ranges abstain instead of picking one', () => {
    const outline = [
      { name: 'a', kind: 'function', start: 1, end: 5, parent: null },
      { name: 'b', kind: 'function', start: 1, end: 5, parent: null },
    ];
    assert.strictEqual(resolveEnclosing(outline, 3), null);
  });

  test('hits in one symbol are grouped on one line', () => {
    const root = project({ 'src/a.js': 'function a() {\n  return 1;\n}\n' });
    const event = {
      tool_name: 'Bash',
      tool_input: { command: 'rg x' },
      tool_response: { stdout: 'src/a.js:2:x\nsrc/a.js:3:y' },
    };
    const text = annotate(event, { projectRoot: root });
    assert.strictEqual(text.split('\n').filter((l) => /^src\/.+ <- /.test(l)).length, 1);
    assert.match(text, /<- 2,3/);
  });

  test('a same-size edit with a restored mtime is not served from cache', () => {
    const root = project({ 'src/a.js': 'function a() {\n}\n' });
    const file = path.join(root, 'src', 'a.js');
    const cache = createOutlineCache({ projectRoot: root });
    const first = cache.get(file);
    const { mtime } = statSync(file);
    writeFileSync(file, 'function b() {\n}\n'); // same size
    utimesSync(file, mtime, mtime); // pretend mtime did not change
    const second = cache.get(file);
    assert.notStrictEqual(second, first);
    assert.strictEqual(second[0].name, 'b');
  });
});
