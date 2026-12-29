/**
 * Project checks — detect and run the project's own typecheck / lint / test
 * commands, so "done" is backed by the project's instruments rather than the
 * agent's word.
 *
 * Used by `rune verify --checks` and by the completion-gate Stop hook
 * (`compiler/commands/hook-dispatch.js`).
 *
 * Detection order (first match wins per project type, all types are merged):
 *   1. `.rune/checks.json` — `{ "enabled": true, "checks": [{ "name", "run", "kind" }], "timeoutMs" }`
 *   2. package.json — `typecheck`/`type-check`/`check-types`/`tsc` script (else local `tsc --noEmit`
 *      when tsconfig.json exists), `lint` script, `test` script (npm's placeholder ignored)
 *   3. Python — ruff / mypy when configured and on PATH, pytest when tests exist
 *   4. Go — `go vet ./...`, `go test ./...`
 *   5. Rust — `cargo clippy` (when installed), `cargo test`
 *
 * A tool that is not installed is reported as SKIP with the reason, never as a
 * pass. A test command that exits 0 after running zero tests is a FAIL — a zero
 * is only evidence once the instrument is shown live (see skills/verification).
 *
 * Results are cached per working-tree hash (a temporary git index, so the
 * user's real index is never touched), so an unchanged tree never re-runs.
 */

import { execFileSync, spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { copyFileSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const DEFAULT_CHECK_TIMEOUT_MS = 300_000;
export const DEFAULT_TOTAL_BUDGET_MS = 540_000;
const TAIL_LINES = 25;
const IS_WIN = process.platform === 'win32';

/** Paths excluded from change detection and the cache key (Rune's own state). */
const EXCLUDE_PATHSPEC = [':(exclude).rune', ':(exclude).rune/**'];

function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf-8'));
  } catch {
    return null;
  }
}

function readText(file) {
  try {
    return readFileSync(file, 'utf-8');
  } catch {
    return '';
  }
}

/** Is `bin` resolvable on PATH? (`env.PATH` overridable for tests.) */
export function onPath(bin, env = process.env) {
  const dirs = String(env.PATH || env.Path || '')
    .split(path.delimiter)
    .filter(Boolean);
  const exts = IS_WIN ? String(env.PATHEXT || '.EXE;.CMD;.BAT;.COM').split(';') : [''];
  for (const dir of dirs) {
    for (const ext of exts) {
      if (existsSync(path.join(dir, bin + ext.toLowerCase())) || existsSync(path.join(dir, bin + ext))) return true;
    }
  }
  return false;
}

function packageManager(root) {
  if (existsSync(path.join(root, 'pnpm-lock.yaml'))) return 'pnpm';
  if (existsSync(path.join(root, 'yarn.lock'))) return 'yarn';
  if (existsSync(path.join(root, 'bun.lockb')) || existsSync(path.join(root, 'bun.lock'))) return 'bun';
  return 'npm';
}

const TYPECHECK_SCRIPTS = ['typecheck', 'type-check', 'check-types', 'types', 'tsc'];
const NPM_PLACEHOLDER = /no test specified/i;

function nodeChecks(root, env) {
  const pkg = readJson(path.join(root, 'package.json'));
  if (!pkg) return [];
  const scripts = pkg.scripts && typeof pkg.scripts === 'object' ? pkg.scripts : {};
  const pm = packageManager(root);
  const pmMissing = !onPath(pm, env);
  const checks = [];
  const tc = TYPECHECK_SCRIPTS.find((s) => typeof scripts[s] === 'string');
  if (tc) {
    checks.push({ name: 'typecheck', kind: 'typecheck', cmd: pm, args: ['run', tc], missing: pmMissing && pm });
  } else if (existsSync(path.join(root, 'tsconfig.json'))) {
    const tsc = path.join(root, 'node_modules', '.bin', IS_WIN ? 'tsc.cmd' : 'tsc');
    checks.push({
      name: 'typecheck',
      kind: 'typecheck',
      cmd: tsc,
      args: ['--noEmit', '-p', 'tsconfig.json'],
      missing: existsSync(tsc) ? false : 'node_modules/.bin/tsc (install typescript)',
    });
  }
  if (typeof scripts.lint === 'string') {
    checks.push({ name: 'lint', kind: 'lint', cmd: pm, args: ['run', 'lint'], missing: pmMissing && pm });
  }
  if (typeof scripts.test === 'string' && !NPM_PLACEHOLDER.test(scripts.test)) {
    checks.push({ name: 'test', kind: 'test', cmd: pm, args: ['run', 'test'], missing: pmMissing && pm });
  }
  return checks;
}

function pythonChecks(root, env) {
  const pyproject = readText(path.join(root, 'pyproject.toml'));
  const has = (f) => existsSync(path.join(root, f));
  const isPython = pyproject || has('setup.cfg') || has('setup.py') || has('pytest.ini') || has('requirements.txt');
  if (!isPython) return [];
  const checks = [];
  if (/\[tool\.ruff/.test(pyproject) || has('ruff.toml') || has('.ruff.toml')) {
    checks.push({
      name: 'lint',
      kind: 'lint',
      cmd: 'ruff',
      args: ['check', '.'],
      missing: !onPath('ruff', env) && 'ruff',
    });
  }
  if (/\[tool\.mypy/.test(pyproject) || has('mypy.ini')) {
    checks.push({
      name: 'typecheck',
      kind: 'typecheck',
      cmd: 'mypy',
      args: ['.'],
      missing: !onPath('mypy', env) && 'mypy',
    });
  }
  const hasTests =
    /\[tool\.pytest/.test(pyproject) || has('pytest.ini') || has('conftest.py') || has('tests') || has('test');
  if (hasTests) {
    const py = IS_WIN ? 'python' : 'python3';
    checks.push({ name: 'test', kind: 'test', cmd: py, args: ['-m', 'pytest', '-q'], missing: !onPath(py, env) && py });
  }
  return checks;
}

function goChecks(root, env) {
  if (!existsSync(path.join(root, 'go.mod'))) return [];
  const missing = !onPath('go', env) && 'go';
  return [
    { name: 'vet', kind: 'typecheck', cmd: 'go', args: ['vet', './...'], missing },
    { name: 'test', kind: 'test', cmd: 'go', args: ['test', './...'], missing },
  ];
}

function rustChecks(root, env) {
  if (!existsSync(path.join(root, 'Cargo.toml'))) return [];
  const missing = !onPath('cargo', env) && 'cargo';
  const checks = [];
  if (onPath('cargo-clippy', env)) {
    checks.push({
      name: 'clippy',
      kind: 'lint',
      cmd: 'cargo',
      args: ['clippy', '--quiet', '--', '-D', 'warnings'],
      missing,
    });
  }
  checks.push({ name: 'test', kind: 'test', cmd: 'cargo', args: ['test', '--quiet'], missing });
  return checks;
}

/**
 * Work out which checks a project has.
 *
 * @param {string} root
 * @param {{env?: object}} [opts]
 * @returns {{enabled: boolean, source: string, checks: Array<object>, timeoutMs: number}}
 */
export function detectChecks(root, { env = process.env } = {}) {
  const override = readJson(path.join(root, '.rune', 'checks.json'));
  const timeoutMs = Number(env.RUNE_CHECKS_TIMEOUT_MS) || Number(override?.timeoutMs) || DEFAULT_CHECK_TIMEOUT_MS;
  if (override && override.enabled === false)
    return { enabled: false, source: '.rune/checks.json', checks: [], timeoutMs };
  if (override && Array.isArray(override.checks)) {
    const checks = override.checks
      .filter((c) => c && typeof c.name === 'string' && (typeof c.run === 'string' || Array.isArray(c.run)))
      .map((c) => ({
        name: c.name,
        kind: ['test', 'lint', 'typecheck'].includes(c.kind) ? c.kind : c.name === 'test' ? 'test' : 'other',
        run: c.run,
        missing: false,
      }));
    return { enabled: true, source: '.rune/checks.json', checks, timeoutMs };
  }
  const checks = [
    ...nodeChecks(root, env),
    ...pythonChecks(root, env),
    ...goChecks(root, env),
    ...rustChecks(root, env),
  ];
  return { enabled: true, source: 'detected', checks, timeoutMs };
}

/**
 * Count the tests a runner reports it executed. `null` = could not tell.
 * Exported for tests.
 */
export function countTests(output, exitStatus) {
  const text = String(output || '');
  let m = text.match(/^\s*[ℹ#] tests (\d+)\s*$/m); // node:test (spec + tap)
  if (m) return Number(m[1]);
  m = text.match(/^\s*Tests:\s.*?(\d+) total/m); // jest
  if (m) return Number(m[1]);
  m = text.match(/^\s*Tests\s+.*?(\d+) passed/m) || text.match(/^\s*Tests\s+.*?\((\d+)\)/m); // vitest
  if (m) return Number(m[1]);
  m = text.match(/(\d+) passing/); // mocha
  if (m) return Number(m[1]);
  const cargo = [...text.matchAll(/test result: \w+\. (\d+) passed; (\d+) failed/g)];
  if (cargo.length) return cargo.reduce((n, x) => n + Number(x[1]) + Number(x[2]), 0);
  if (/^(ok|FAIL|\?)\s+\S+/m.test(text)) {
    // go test: count packages that actually ran tests
    return (text.match(/^(ok|FAIL)\s+\S+/gm) || []).length;
  }
  if (exitStatus === 5 && /no tests ran|collected 0 items/i.test(text)) return 0; // pytest
  m = text.match(/(\d+) (passed|failed)/); // pytest summary
  if (m) {
    const passed = Number(text.match(/(\d+) passed/)?.[1] || 0);
    const failed = Number(text.match(/(\d+) failed/)?.[1] || 0);
    return passed + failed;
  }
  if (/collected 0 items|no tests ran/i.test(text)) return 0;
  return null;
}

function tail(text, n = TAIL_LINES) {
  const lines = String(text || '')
    .replace(/\r\n/g, '\n')
    .split('\n');
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  return lines.slice(-n).join('\n');
}

function commandLabel(check) {
  if (check.run) return Array.isArray(check.run) ? check.run.join(' ') : check.run;
  return [path.basename(check.cmd), ...check.args].join(' ');
}

/**
 * Run one check. @returns {object} result with status pass|fail|skip|timeout
 */
export function runCheck(root, check, { timeoutMs = DEFAULT_CHECK_TIMEOUT_MS, env = process.env } = {}) {
  const label = commandLabel(check);
  if (check.missing)
    return {
      name: check.name,
      kind: check.kind,
      command: label,
      status: 'skip',
      reason: `${check.missing} not installed`,
    };
  const started = Date.now();
  let res;
  const childEnv = { ...env, CI: env.CI || '1', FORCE_COLOR: '0' };
  // A parent `node --test` makes child runners report over its private protocol instead of text.
  delete childEnv.NODE_TEST_CONTEXT;
  const opts = {
    cwd: root,
    env: childEnv,
    encoding: 'utf-8',
    timeout: timeoutMs,
    maxBuffer: 32 * 1024 * 1024,
    windowsHide: true,
  };
  if (check.run && !Array.isArray(check.run)) {
    res = spawnSync(check.run, { ...opts, shell: true });
  } else if (check.run) {
    res = spawnSync(check.run[0], check.run.slice(1), { ...opts, shell: IS_WIN && !/\.exe$/i.test(check.run[0]) });
  } else {
    // npm/pnpm/yarn are .cmd shims on Windows; spawning them needs a shell there.
    res = spawnSync(check.cmd, check.args, { ...opts, shell: IS_WIN });
  }
  const ms = Date.now() - started;
  const output = `${res.stdout || ''}\n${res.stderr || ''}`;
  const base = { name: check.name, kind: check.kind, command: label, ms };
  if (res.error && res.error.code === 'ETIMEDOUT') {
    return {
      ...base,
      status: 'timeout',
      reason: `timed out after ${Math.round(timeoutMs / 1000)}s`,
      tail: tail(output),
    };
  }
  if (res.error) return { ...base, status: 'skip', reason: res.error.message };
  const count = check.kind === 'test' ? countTests(output, res.status) : null;
  if (res.status === 0 && check.kind === 'test' && count === 0) {
    return {
      ...base,
      status: 'fail',
      exitCode: 0,
      count,
      reason: '0 tests ran — a suite that runs nothing is not a pass',
      tail: tail(output),
    };
  }
  if (res.status === 0) return { ...base, status: 'pass', exitCode: 0, count };
  return { ...base, status: 'fail', exitCode: res.status, count, reason: `exit ${res.status}`, tail: tail(output) };
}

/**
 * Hash of the working tree (tracked + untracked, honouring .gitignore, minus
 * `.rune/`), via a throwaway index so the real index is untouched.
 * Returns null outside a git repo.
 */
export function worktreeKey(root) {
  let tmp;
  try {
    const gitIndex = execFileSync('git', ['rev-parse', '--git-path', 'index'], {
      cwd: root,
      encoding: 'utf-8',
      timeout: 5000,
      windowsHide: true,
    }).trim();
    const indexPath = path.resolve(root, gitIndex);
    tmp = path.join(os.tmpdir(), `rune-checks-index-${randomBytes(6).toString('hex')}`);
    if (existsSync(indexPath)) copyFileSync(indexPath, tmp);
    const env = { ...process.env, GIT_INDEX_FILE: tmp };
    execFileSync('git', ['add', '-A', '--', '.', ...EXCLUDE_PATHSPEC], {
      cwd: root,
      env,
      stdio: 'ignore',
      timeout: 30_000,
      windowsHide: true,
    });
    return execFileSync('git', ['write-tree'], {
      cwd: root,
      env,
      encoding: 'utf-8',
      timeout: 10_000,
      windowsHide: true,
    }).trim();
  } catch {
    return null;
  } finally {
    if (tmp) rmSync(tmp, { force: true });
  }
}

/** Uncommitted changes outside `.rune/`, or null outside a git repo. */
export function changedFiles(root) {
  try {
    return execFileSync('git', ['status', '--porcelain', '--', '.', ...EXCLUDE_PATHSPEC], {
      cwd: root,
      encoding: 'utf-8',
      timeout: 10_000,
      windowsHide: true,
    })
      .split('\n')
      .filter(Boolean);
  } catch {
    return null;
  }
}

/** Per-project state file (cache + loop guard), kept outside the repo. */
export function stateFilePath(root) {
  const id = createHash('sha1').update(path.resolve(root)).digest('hex').slice(0, 16);
  return path.join(process.env.RUNE_CHECKS_STATE_DIR || os.tmpdir(), `rune-checks-${id}.json`);
}

export function readState(root) {
  return readJson(stateFilePath(root)) || {};
}

export function writeState(root, state) {
  try {
    writeFileSync(stateFilePath(root), JSON.stringify(state));
  } catch {
    // best effort
  }
}

/**
 * Detect + run every check, reusing the cached result for an unchanged tree.
 *
 * @returns {{enabled:boolean, source:string, tree:string|null, cached:boolean, ok:boolean, ran:number, checks:object[]}}
 */
export function runChecks(root, { env = process.env, cache = true, plan } = {}) {
  const detected = plan || detectChecks(root, { env });
  if (!detected.enabled || detected.checks.length === 0) {
    return {
      enabled: detected.enabled,
      source: detected.source,
      tree: null,
      cached: false,
      ok: true,
      ran: 0,
      checks: [],
    };
  }
  const tree = cache ? worktreeKey(root) : null;
  const state = readState(root);
  if (cache && tree && state.tree === tree && Array.isArray(state.checks)) {
    return {
      enabled: true,
      source: detected.source,
      tree,
      cached: true,
      ok: state.ok,
      ran: state.ran,
      checks: state.checks,
    };
  }
  const deadline = Date.now() + (Number(env.RUNE_CHECKS_BUDGET_MS) || DEFAULT_TOTAL_BUDGET_MS);
  const checks = [];
  for (const check of detected.checks) {
    const left = deadline - Date.now();
    if (left <= 1000) {
      checks.push({
        name: check.name,
        kind: check.kind,
        command: commandLabel(check),
        status: 'timeout',
        reason: 'total check budget used up',
      });
      continue;
    }
    checks.push(runCheck(root, check, { timeoutMs: Math.min(detected.timeoutMs, left), env }));
  }
  const ok = !checks.some((c) => c.status === 'fail');
  const ran = checks.filter((c) => c.status === 'pass' || c.status === 'fail').length;
  if (cache && tree) writeState(root, { ...state, tree, ok, ran, checks, ts: new Date().toISOString() });
  return { enabled: true, source: detected.source, tree, cached: false, ok, ran, checks };
}

const MARK = { pass: '✓', fail: '✗', skip: '–', timeout: '⧗' };

/** One line per check, e.g. `✓ test (npm run test) — 42 tests`. */
export function summarizeChecks(result) {
  return result.checks
    .map((c) => {
      const extra = [c.count != null ? `${c.count} tests` : '', c.reason || ''].filter(Boolean).join(', ');
      return `  ${MARK[c.status] || '?'} ${c.name} (${c.command})${extra ? ` — ${extra}` : ''}`;
    })
    .join('\n');
}

/** Failure detail: last lines of each failing check. */
export function failureDetail(result) {
  return result.checks
    .filter((c) => c.status === 'fail' && c.tail)
    .map((c) => `--- ${c.name}: last lines ---\n${c.tail}`)
    .join('\n');
}

/** Human / JSON report for `rune verify --checks`. */
export function formatChecksReport(result, { json = false } = {}) {
  if (json) return `${JSON.stringify(result, null, 2)}\n`;
  if (!result.enabled) return '  rune verify --checks: disabled by .rune/checks.json\n';
  if (result.checks.length === 0)
    return '  rune verify --checks: no typecheck/lint/test commands detected (add .rune/checks.json)\n';
  const head = result.ok ? '  checks GREEN' : '  checks RED';
  const lines = [
    `${head}${result.cached ? ' (cached for this tree)' : ''} — ${result.ran} ran`,
    summarizeChecks(result),
  ];
  if (!result.ok) lines.push(failureDetail(result));
  return `${lines.join('\n')}\n`;
}
