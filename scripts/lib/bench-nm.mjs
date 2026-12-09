// bench-nm — locate (or create) a Neural Memory install for the `with+nm` benchmark arm.
//
// The arm needs the `nmem-mcp` MCP server from the `neural-memory` PyPI package. Resolution order:
//   1. $RUNE_BENCH_NMEM_MCP                (explicit path to nmem-mcp)
//   2. the cached venv  <cache>/nm-venv    (<cache> = $RUNE_BENCH_CACHE, %LOCALAPPDATA%\rune-bench, or ~/.cache/rune-bench)
//   3. create that venv with the first python found and `pip install neural-memory`
//      ($RUNE_BENCH_NM_VERSION pins a version; default = latest)
// Each benchmark run then points the server at its own empty brain via NEURALMEMORY_DIR, so runs never
// share or touch a real brain (~/.neuralmemory).

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

const win = process.platform === 'win32';

export function cacheDir(env = process.env) {
  if (env.RUNE_BENCH_CACHE) return env.RUNE_BENCH_CACHE;
  if (win && env.LOCALAPPDATA) return path.join(env.LOCALAPPDATA, 'rune-bench');
  return path.join(homedir(), '.cache', 'rune-bench');
}

export function venvBin(venv, name) {
  return path.join(venv, win ? 'Scripts' : 'bin', win ? `${name}.exe` : name);
}

function findPython() {
  for (const [bin, ...pre] of [['py', '-3'], ['python3'], ['python']]) {
    const r = spawnSync(bin, [...pre, '--version'], { encoding: 'utf8', timeout: 15_000 });
    if (r.status === 0 && /Python 3\./.test(`${r.stdout}${r.stderr}`)) return { bin, pre };
  }
  return null;
}

function run(bin, args, timeout = 600_000) {
  const r = spawnSync(bin, args, { encoding: 'utf8', timeout, stdio: ['ignore', 'pipe', 'pipe'] });
  if (r.status !== 0)
    throw new Error(
      `${path.basename(bin)} ${args.slice(0, 3).join(' ')} failed: ${(r.stderr || r.stdout || '').trim().split('\n').slice(-2).join(' | ')}`,
    );
  return r.stdout;
}

/** @returns {{ bin: string, version: string|null }} */
export function resolveNm({ env = process.env, install = true, log = (m) => console.error(m) } = {}) {
  let bin = env.RUNE_BENCH_NMEM_MCP;
  if (bin && !existsSync(bin)) throw new Error(`RUNE_BENCH_NMEM_MCP does not exist: ${bin}`);
  if (!bin) {
    const venv = path.join(cacheDir(env), 'nm-venv');
    const cached = venvBin(venv, 'nmem-mcp');
    if (existsSync(cached)) bin = cached;
    else if (install) {
      const py = findPython();
      if (!py)
        throw new Error('with+nm needs Python 3 to install neural-memory (pip install neural-memory); none found');
      log(`bench: installing neural-memory into ${venv} …`);
      mkdirSync(path.dirname(venv), { recursive: true });
      run(py.bin, [...py.pre, '-m', 'venv', venv]);
      const pkg = env.RUNE_BENCH_NM_VERSION ? `neural-memory==${env.RUNE_BENCH_NM_VERSION}` : 'neural-memory';
      run(venvBin(venv, 'python'), ['-m', 'pip', 'install', '-q', pkg]);
      if (!existsSync(cached)) throw new Error(`neural-memory installed but ${cached} is missing`);
      bin = cached;
    } else throw new Error('neural-memory is not installed (pip install neural-memory)');
  }
  const nmem = path.join(path.dirname(bin), win ? 'nmem.exe' : 'nmem');
  let version = null;
  if (existsSync(nmem)) {
    const r = spawnSync(nmem, ['--version'], { encoding: 'utf8', timeout: 30_000 });
    version = (r.stdout || '').trim().split('\n')[0] || null;
  }
  return { bin, version };
}

/** Env for one run's private brain: a fresh directory per run, a fixed brain name. */
export function nmRunEnv(brainDir) {
  return { NEURALMEMORY_DIR: brainDir, NMEM_BRAIN: 'bench' };
}

/** Registered under this name so Rune's `neural-memory` skill finds its tools (`mcp__neural-memory__nmem_*`). */
export const MCP_SERVER_NAME = 'neural-memory';

/** What the agent is told in the `with+nm` arm (both sessions). It is the only prompt difference. */
export const NM_PROMPT = [
  '',
  'A Neural Memory MCP server (`neural-memory`) is connected. At the start, recall what is already known about this project',
  '(nmem_recall). Before you finish, save the decisions and non-obvious pitfalls you discovered (nmem_remember) so a',
  'later session can use them.',
].join('\n');
