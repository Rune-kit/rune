// Rune Auto-Format Hook
// PostToolUse hook on Edit/Write/apply_patch — runs the project's own Prettier on the edited file.
//
// Runs only when the project opted into Prettier: a local node_modules/.bin/prettier AND a
// Prettier config (.prettierrc*, prettier.config.*, or a "prettier" key in package.json).
// Never downloads Prettier (no bare `npx`), never formats a project that did not ask for it.
//
// Input: the hook payload on stdin (Claude Code, Codex, Grok); CLAUDE_TOOL_INPUT is a legacy
// fallback. Reading only that env var made this hook a silent no-op on stdin runtimes.

const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { captureConsole } = require('../lib/hook-output.cjs');
const { readHookInput } = require('../lib/hook-stdin.cjs');

captureConsole('PostToolUse');

const IS_WIN = process.platform === 'win32';
const FORMATTABLE = /\.(js|jsx|mjs|cjs|ts|tsx|json|css|scss|md|html|yaml|yml)$/i;
const CONFIGS = [
  '.prettierrc',
  '.prettierrc.json',
  '.prettierrc.yaml',
  '.prettierrc.yml',
  '.prettierrc.js',
  '.prettierrc.cjs',
  '.prettierrc.mjs',
  '.prettierrc.toml',
  'prettier.config.js',
  'prettier.config.cjs',
  'prettier.config.mjs',
];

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
  const patch = typeof input.command === 'string' ? input.command : '';
  for (const m of patch.matchAll(/^\*\*\* (?:Update|Add) File: (.+)$/gm)) files.push(m[1].trim());
  const cwd = (data && data.cwd) || process.cwd();
  return [...new Set(files)].map((f) => path.resolve(cwd, f));
}

/** Nearest dir (walking up) that has both a local prettier bin and a prettier config. */
function prettierRoot(file) {
  let dir = path.dirname(file);
  for (let i = 0; i < 40; i++) {
    const bin = path.join(dir, 'node_modules', '.bin', IS_WIN ? 'prettier.cmd' : 'prettier');
    if (fs.existsSync(bin)) {
      let configured = CONFIGS.some((c) => fs.existsSync(path.join(dir, c)));
      if (!configured) {
        try {
          configured = 'prettier' in JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf-8'));
        } catch {}
      }
      return configured ? { dir, bin } : null;
    }
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
  return null;
}

const { data } = readHookInput();
for (const file of editedFiles(data)) {
  if (!FORMATTABLE.test(file) || !fs.existsSync(file)) continue;
  const root = prettierRoot(file);
  if (!root) continue;
  try {
    // .cmd shims need a shell on Windows; quote the path so spaces survive it.
    const target = IS_WIN ? `"${file}"` : file;
    execFileSync(root.bin, ['--write', target], { cwd: root.dir, stdio: 'pipe', timeout: 10_000, shell: IS_WIN });
  } catch (e) {
    console.log(`[Rune auto-format] Prettier failed on ${path.basename(file)}: ${String(e.message).split('\n')[0]}`);
  }
}
process.exit(0);
