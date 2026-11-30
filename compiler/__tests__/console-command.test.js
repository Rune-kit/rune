import assert from 'node:assert';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { BUSINESS_PRICE, cmdConsole, resolveConsole, splitConsoleArgs } from '../commands/console.js';

describe('rune console launcher', () => {
  let tmp;
  let biz;
  const none = () => ({ pro: null, business: null });
  before(() => {
    tmp = mkdtempSync(path.join(tmpdir(), 'rune-console-'));
    biz = path.join(tmp, 'Business');
    mkdirSync(path.join(biz, 'hooks'), { recursive: true });
    writeFileSync(path.join(biz, 'hooks', 'manifest.json'), '{"version":"1.0.0"}');
  });
  after(() => rmSync(tmp, { recursive: true, force: true }));

  test('splits --business-root off and passes the rest through untouched', () => {
    assert.deepStrictEqual(splitConsoleArgs(['build', '--business-root', '/b', '--demo', 'minimal']), {
      businessRoot: '/b',
      rest: ['build', '--demo', 'minimal'],
    });
    assert.deepStrictEqual(splitConsoleArgs(['--business-root=/c', '--no-open']), {
      businessRoot: '/c',
      rest: ['--no-open'],
    });
  });

  test('without Business: upsell with the single-source price, exit 1', async () => {
    const out = [];
    const code = await cmdConsole({ projectRoot: tmp, argv: [], log: (l) => out.push(l), detect: none });
    assert.strictEqual(code, 1);
    assert.match(out.join('\n'), /Business Console/);
    assert.ok(out.join('\n').includes(BUSINESS_PRICE));
    assert.strictEqual(BUSINESS_PRICE, '$149 lifetime');
  });

  test('Business without console/: asks to update', async () => {
    const out = [];
    const code = await cmdConsole({
      projectRoot: tmp,
      argv: ['--business-root', biz],
      log: (l) => out.push(l),
      detect: none,
    });
    assert.strictEqual(code, 1);
    assert.match(out.join('\n'), /no console yet/);
    assert.strictEqual(resolveConsole(tmp, { businessRoot: biz, detect: none }).status, 'outdated');
  });

  test('detected Business with console/: imports its main() with the remaining argv', async () => {
    mkdirSync(path.join(biz, 'console'), { recursive: true });
    writeFileSync(
      path.join(biz, 'console', 'cli.mjs'),
      'export async function main(argv, o) { o.log("got " + argv.join(" ")); return 0; }\n',
    );
    const detect = () => ({ pro: null, business: { path: path.join(biz, 'hooks', 'manifest.json'), source: 'test' } });
    const r = resolveConsole(tmp, { detect });
    assert.strictEqual(r.status, 'ok');
    assert.strictEqual(r.entry, path.join(biz, 'console', 'cli.mjs'));
    const out = [];
    const code = await cmdConsole({ projectRoot: tmp, argv: ['build', '--demo'], log: (l) => out.push(l), detect });
    assert.strictEqual(code, 0);
    assert.deepStrictEqual(out, ['got build --demo']);
  });
});
