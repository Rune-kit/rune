// Rune Typecheck Hook — PostToolUse on Edit/Write/apply_patch
//
// After an edit, run the project's type checker on the edited file's project and
// hand the errors back to the model as `additionalContext`:
//   .ts .tsx .mts .cts → tsc --noEmit -p <nearest tsconfig.json>  (local node_modules/.bin/tsc)
//   .py                → pyright (pyrightconfig.json / [tool.pyright]) or mypy ([tool.mypy] / mypy.ini)
//   .go                → go vet ./<package dir>  (from the go.mod root)
// Errors in the edited file are listed first, then a count of the rest.
//
// Input: the hook payload on stdin (Claude Code, Codex, Grok); CLAUDE_TOOL_INPUT is a
// legacy fallback only. Earlier versions read ONLY that env var, so on runtimes that
// send stdin this hook never saw a file path and silently did nothing.
//
// Advisory: never blocks (exit 0). Blocking on red checks belongs to the
// completion-gate Stop hook (`rune verify --checks`). Tool missing → silent skip.

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { readHookInput } = require('../lib/hook-stdin.cjs');

const TIMEOUT_MS = Number(process.env.RUNE_TYPECHECK_TIMEOUT_MS) || 60_000;
const MAX_LISTED = 8;
const IS_WIN = process.platform === 'win32';

/** Edited file paths from a Claude/Codex/Grok payload (apply_patch included). */
function editedFiles(data) {
  let input = data && typeof data.tool_input === 'object' && data.tool_input ? data.tool_input : null;
  if (!input) {
    try {
      input = JSON.parse(process.env.CLAUDE_TOOL_INPUT || '{}');
    } catch {
      input = {};
    }
  }
  const files = [];
  const direct = input.file_path || input.filePath || input.path;
  if (typeof direct === 'string' && direct) files.push(direct);
  const patch = typeof input.command === 'string' ? input.command : typeof input.input === 'string' ? input.input : '';
  for (const m of patch.matchAll(/^\*\*\* (?:Update|Add) File: (.+)$/gm)) files.push(m[1].trim());
  const cwd = (data && data.cwd) || process.cwd();
  return [...new Set(files)].map((f) => path.resolve(cwd, f));
}

function findUp(startDir, names) {
  let dir = startDir;
  for (let i = 0; i < 40; i++) {
    for (const n of names) if (fs.existsSync(path.join(dir, n))) return { dir, name: n };
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
  return null;
}

function onPath(bin) {
  const exts = IS_WIN ? ['.exe', '.cmd', '.bat', ''] : [''];
  return String(process.env.PATH || '')
    .split(path.delimiter)
    .filter(Boolean)
    .some((d) => exts.some((e) => fs.existsSync(path.join(d, bin + e))));
}

function run(cmd, args, cwd) {
  const shell = IS_WIN && /\.cmd$/i.test(cmd);
  // .cmd shims need a shell on Windows; quote every argument so paths with spaces survive it.
  const argv = shell ? args.map((a) => `"${a}"`) : args;
  const res = spawnSync(shell ? `"${cmd}"` : cmd, argv, { cwd, encoding: 'utf-8', timeout: TIMEOUT_MS, shell });
  if (res.error) return null;
  return { status: res.status, out: `${res.stdout || ''}\n${res.stderr || ''}` };
}

/** Split error lines into those about `file` and the rest. */
function partition(lines, file, root) {
  const rel = path.relative(root, file).split(path.sep).join('/');
  const base = path.basename(file);
  const mine = [];
  const other = [];
  for (const l of lines) {
    const norm = l.split('\\').join('/');
    (norm.includes(rel) || norm.startsWith(base) ? mine : other).push(l.trim());
  }
  return { mine, other };
}

function typescript(file) {
  const found = findUp(path.dirname(file), ['tsconfig.json']);
  if (!found) return null;
  const binHit = findUp(found.dir, [path.join('node_modules', '.bin', IS_WIN ? 'tsc.cmd' : 'tsc')]);
  if (!binHit) return null; // no local TypeScript — never trigger a network install
  const tsc = path.join(binHit.dir, binHit.name);
  const r = run(tsc, ['--noEmit', '--pretty', 'false', '-p', path.join(found.dir, 'tsconfig.json')], found.dir);
  if (!r || r.status === 0) return null;
  const lines = r.out.split('\n').filter((l) => /error TS\d+/.test(l));
  return lines.length ? { tool: 'tsc', root: found.dir, lines } : null;
}

function python(file) {
  const found = findUp(path.dirname(file), ['pyproject.toml', 'pyrightconfig.json', 'mypy.ini', 'setup.cfg']);
  if (!found) return null;
  const root = found.dir;
  let pyproject = '';
  try {
    pyproject = fs.readFileSync(path.join(root, 'pyproject.toml'), 'utf-8');
  } catch {}
  if ((fs.existsSync(path.join(root, 'pyrightconfig.json')) || /\[tool\.pyright/.test(pyproject)) && onPath('pyright')) {
    const r = run('pyright', [file], root);
    if (!r || r.status === 0) return null;
    const lines = r.out.split('\n').filter((l) => / - error: /.test(l));
    return lines.length ? { tool: 'pyright', root, lines } : null;
  }
  if ((fs.existsSync(path.join(root, 'mypy.ini')) || /\[tool\.mypy/.test(pyproject)) && onPath('mypy')) {
    const r = run('mypy', ['--no-color-output', '--no-error-summary', file], root);
    if (!r || r.status === 0) return null;
    const lines = r.out.split('\n').filter((l) => /: error: /.test(l));
    return lines.length ? { tool: 'mypy', root, lines } : null;
  }
  return null;
}

function golang(file) {
  const found = findUp(path.dirname(file), ['go.mod']);
  if (!found || !onPath('go')) return null;
  const relDir = path.relative(found.dir, path.dirname(file)).split(path.sep).join('/') || '.';
  const r = run('go', ['vet', `./${relDir === '.' ? '' : relDir}`], found.dir);
  if (!r || r.status === 0) return null;
  const lines = r.out.split('\n').filter((l) => /\.go:\d+:\d+: /.test(l));
  return lines.length ? { tool: 'go vet', root: found.dir, lines } : null;
}

function checkFile(file) {
  if (/\.(ts|tsx|mts|cts)$/i.test(file)) return typescript(file);
  if (/\.py$/i.test(file)) return python(file);
  if (/\.go$/i.test(file)) return golang(file);
  return null;
}

function main() {
  const { data } = readHookInput();
  const reports = [];
  const seen = new Set();
  for (const file of editedFiles(data)) {
    const result = checkFile(file);
    if (!result) continue;
    const key = `${result.tool}:${result.root}`;
    if (seen.has(key)) continue; // one project-wide run per tool/root
    seen.add(key);
    const { mine, other } = partition(result.lines, file, result.root);
    const listed = [...mine, ...other].slice(0, MAX_LISTED);
    const more = mine.length + other.length - listed.length;
    reports.push(
      [
        `[Rune typecheck] ${result.tool}: ${mine.length} error(s) in ${path.basename(file)}, ${other.length} elsewhere in the project.`,
        ...listed.map((l) => `  ${l}`),
        ...(more > 0 ? [`  … and ${more} more.`] : []),
      ].join('\n'),
    );
  }
  if (!reports.length) return;
  const text = reports.join('\n');
  fs.writeSync(1, `${JSON.stringify({ hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: text } })}\n`);
}

try {
  main();
} catch {
  // never break the agent loop
}
process.exit(0);
