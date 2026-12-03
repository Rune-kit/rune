/**
 * `rune console` — thin launcher for the Rune Business Console.
 *
 * The console itself ships in the (private) Business repo under `console/`; this command only finds it with the
 * same tier detection as `rune setup` ($RUNE_BUSINESS_ROOT, sibling ../Business, well-known paths, or
 * `--business-root <dir>`) and hands it the remaining argv. Without Business it prints what the console is and
 * where to get it. Nothing is downloaded or phoned home.
 */

import { existsSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { detectTiers } from './setup.js';

/** Single source for the Business price shown by the CLI (README/landing say the same). */
export const BUSINESS_PRICE = '$149 lifetime';
export const BUSINESS_URL = 'https://rune-kit.github.io/rune#pricing';
export const CONSOLE_DEMO_URL = 'https://rune-kit.github.io/rune/business-console.html';

/** Strip `--business-root <dir>` from argv; everything else goes to the console untouched. */
export function splitConsoleArgs(argv) {
  const rest = [];
  let businessRoot = null;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--business-root') {
      businessRoot = argv[i + 1] ?? null;
      i++;
    } else if (argv[i].startsWith('--business-root=')) businessRoot = argv[i].slice('--business-root='.length);
    else rest.push(argv[i]);
  }
  return { businessRoot, rest };
}

/**
 * @returns {{ status: 'ok'|'outdated'|'missing', root?: string, entry?: string, source?: string }}
 */
export function resolveConsole(projectRoot, { businessRoot = null, detect = detectTiers } = {}) {
  let root = null;
  let source = null;
  if (businessRoot) {
    root = path.resolve(projectRoot, businessRoot);
    source = '--business-root';
  } else {
    const found = detect(projectRoot)?.business;
    if (found?.path) {
      root = path.dirname(path.dirname(found.path));
      source = found.source;
    }
  }
  if (!root || !existsSync(path.join(root, 'hooks', 'manifest.json'))) return { status: 'missing' };
  const entry = path.join(root, 'console', 'cli.mjs');
  if (!existsSync(entry)) return { status: 'outdated', root, source };
  return { status: 'ok', root, entry, source };
}

export function upsellLines() {
  return [
    '',
    '  ⬢ Rune Business Console — Business tier',
    '',
    '  One local page for what your agents produced for the company: deadlines (contract notices, NDA',
    '  expiries, filing dates), contracts and NDAs with risk scores, compliance gaps, and the rules and',
    '  sources behind every number. Loopback only on your machine; a live server can mark deadlines and run a what-if.',
    '',
    `  Sample data (fictional company): ${CONSOLE_DEMO_URL}`,
    `  Requires Rune Business (${BUSINESS_PRICE}), which includes Pro. ${BUSINESS_URL}`,
    '  Already have it? Point Rune at it: RUNE_BUSINESS_ROOT=<path> or rune console --business-root <path>',
    '',
  ];
}

/** @returns {Promise<number>} exit code */
export async function cmdConsole({
  projectRoot,
  argv,
  log = console.log,
  detect = detectTiers,
  importer = (u) => import(u),
}) {
  const { businessRoot, rest } = splitConsoleArgs(argv);
  const found = resolveConsole(projectRoot, { businessRoot, detect });
  if (found.status === 'missing') {
    for (const l of upsellLines()) log(l);
    return 1;
  }
  if (found.status === 'outdated') {
    log(`  ✗ Rune Business at ${found.root} has no console yet. Update it: rune update (or git pull in that folder).`);
    return 1;
  }
  const mod = await importer(pathToFileURL(found.entry).href);
  if (typeof mod.main !== 'function') {
    log(`  ✗ ${found.entry} does not export main(); update Rune Business.`);
    return 1;
  }
  return (await mod.main(rest, { cwd: projectRoot, log })) ?? 0;
}
