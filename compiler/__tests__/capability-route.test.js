import assert from 'node:assert';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { CAPABILITIES, ROUTES, routeCapabilities } from '../lib/capability-route.js';

const ALL = [...CAPABILITIES];

describe('capability vocabulary', () => {
  test('is frozen and every route only names known capabilities', () => {
    assert.ok(Object.isFrozen(CAPABILITIES));
    assert.ok(Object.isFrozen(ROUTES));
    assert.ok(Object.isFrozen(ROUTES[0]));
    assert.ok(Object.isFrozen(ROUTES[0].capabilities));
    const known = new Set(CAPABILITIES);
    for (const route of ROUTES) {
      for (const cap of route.capabilities) assert.ok(known.has(cap), `${route.role}: ${cap}`);
    }
  });
});

describe('routeCapabilities', () => {
  test('picks the cheapest route that covers the requirement', () => {
    const r = routeCapabilities({ requires: ['tools'], available: ['tools', 'fast'] });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.routes[0].role, 'executor');
    assert.deepStrictEqual(r.routes[0].extra, ['fast']);
  });

  test('falls back to the only capable route', () => {
    const r = routeCapabilities({ requires: ['vision'], available: ALL });
    assert.strictEqual(r.ok, true);
    assert.deepStrictEqual(r.routes.map((x) => x.role), ['frontier']);
  });

  test('prefers a local route when asked', () => {
    const opts = { requires: ['tools'], available: ['tools', 'fast', 'local'] };
    assert.strictEqual(routeCapabilities(opts).routes[0].role, 'executor');
    assert.strictEqual(routeCapabilities({ ...opts, preferLocal: true }).routes[0].role, 'local-heavy');
  });

  test('returns a ranked list in weight order, not declaration order', () => {
    const r = routeCapabilities({ requires: [], available: ALL });
    assert.deepStrictEqual(r.routes.map((x) => x.role), ['quick', 'executor', 'planner', 'local-heavy', 'frontier']);
    const weights = r.routes.map((x) => x.weight);
    assert.deepStrictEqual(weights, [...weights].sort((a, b) => a - b));
  });

  test('handles duplicates, an omitted available list and an exact match', () => {
    const dup = routeCapabilities({ requires: ['tools', 'tools'], available: ['tools', 'fast'] });
    assert.deepStrictEqual(dup.routes[0].extra, ['fast']);

    const omitted = routeCapabilities({ requires: ['tools'] });
    assert.strictEqual(omitted.routes[0].role, 'executor');

    const exact = routeCapabilities({ requires: ['tools', 'fast'], available: ['tools', 'fast'] });
    assert.deepStrictEqual(exact.routes[0].extra, []);
  });

  test('preferLocal never hides a cloud requirement', () => {
    const r = routeCapabilities({ requires: ['vision'], preferLocal: true });
    assert.strictEqual(r.routes[0].role, 'frontier');
    assert.strictEqual(r.routes[0].disclosure, 'cloud');
  });

  test('no match explains the closest route and what is missing', () => {
    const r = routeCapabilities({ requires: ['vision'], available: ['vision'] });
    assert.strictEqual(r.ok, false);
    assert.match(r.reason, /vision/);
    assert.strictEqual(r.closest.role, 'frontier');
    assert.deepStrictEqual(r.closest.missing, ['tools', 'long-context', 'frontier']);
  });

  test('no match with zero fully-covering candidates still names a closest route', () => {
    const r = routeCapabilities({ requires: ['long-context', 'fast'], available: ALL });
    assert.strictEqual(r.ok, false);
    assert.ok(r.closest);
    assert.strictEqual(r.closest.missing.length, 1);
  });

  test('an unknown capability is an error, never a silent default', () => {
    assert.throws(() => routeCapabilities({ requires: ['telepathy'] }), /unknown capability "telepathy"/);
    assert.throws(() => routeCapabilities({ available: ['telepathy'] }), /unknown capability "telepathy"/);
    assert.throws(() => routeCapabilities({ requires: 'tools' }), /array/);
    assert.throws(() => routeCapabilities({ available: 'tools' }), /array/);
  });
});

describe('rune route CLI', () => {
  const RUNE_BIN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'rune.js');

  test('prints ranked routes as JSON', () => {
    const out = execFileSync(
      process.execPath,
      [
        RUNE_BIN, 'route',
        '--requires', 'tools,long-context',
        '--available', 'tools,long-context,fast',
        '--json',
      ],
      { encoding: 'utf8' },
    );
    const doc = JSON.parse(out);
    assert.strictEqual(doc.ok, true);
    assert.strictEqual(doc.routes[0].role, 'planner');
  });

  test('an unknown capability exits 1', () => {
    let code = 0;
    try {
      execFileSync(process.execPath, [RUNE_BIN, 'route', '--requires', 'telepathy'], {
        encoding: 'utf8',
        stdio: 'pipe',
      });
    } catch (err) {
      code = err.status;
    }
    assert.strictEqual(code, 1);
  });

  test('a no-match exits 1 in JSON mode too', () => {
    let err;
    try {
      execFileSync(
        process.execPath,
        [RUNE_BIN, 'route', '--requires', 'vision', '--available', 'vision', '--json'],
        { encoding: 'utf8' },
      );
    } catch (e) {
      err = e;
    }
    assert.strictEqual(err.status, 1);
    assert.strictEqual(JSON.parse(err.stdout).ok, false);
  });
});
