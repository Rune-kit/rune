import assert from 'node:assert';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { createBudgetGuard } from '../lib/budget-guard.js';

let dir;
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'rune-budget-'));
});
afterEach(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
});

const ledger = () => path.join(dir, 'budget', 'session.json');
const guard = (opts = {}) => createBudgetGuard({ limitUsd: 5, statePath: ledger(), ...opts });

describe('budget guard: reservations', () => {
  test('reserves inside the cap and reduces the remaining budget', () => {
    const g = guard();
    const r = g.reserve('council', 2);
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.reservation.role, 'council');
    assert.strictEqual(g.remaining(), 3);
  });

  test('refuses a reservation that would exceed the cap, leaving state unchanged', () => {
    const g = guard({ limitUsd: 5 });
    assert.strictEqual(g.reserve('a', 3).ok, true);
    const refused = g.reserve('b', 3);
    assert.strictEqual(refused.ok, false);
    assert.match(refused.reason, /exceed/i);
    assert.strictEqual(g.remaining(), 2);
  });

  test('two reservations of 3 against a cap of 5: second refused', () => {
    const g = guard();
    assert.strictEqual(g.reserve('a', 3).ok, true);
    assert.strictEqual(g.reserve('b', 3).ok, false);
  });

  test('settling below the reservation restores budget', () => {
    const g = guard();
    const { reservation } = g.reserve('council', 2);
    g.settle(reservation, 0.5);
    assert.strictEqual(g.remaining(), 4.5);
  });

  test('settling above the reservation consumes the overrun', () => {
    const g = guard();
    const { reservation } = g.reserve('council', 1);
    g.settle(reservation, 2);
    assert.strictEqual(g.remaining(), 3);
    assert.strictEqual(g.reserve('next', 3.1).ok, false);
  });

  test('settling an unknown reservation is rejected', () => {
    const g = guard();
    assert.throws(() => g.settle({ id: 'nope' }, 1), /unknown reservation/i);
  });

  test('settle rejects negative or non-finite costs', () => {
    const g = guard();
    const { reservation } = g.reserve('x', 1);
    assert.throws(() => g.settle(reservation, -1), /amount/);
    assert.throws(() => g.settle(reservation, Number.NaN), /amount/);
  });

  test('rejects an invalid cap', () => {
    for (const bad of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      assert.throws(() => createBudgetGuard({ limitUsd: bad }), /limitUsd/);
    }
    assert.throws(() => createBudgetGuard({ limitUsd: 5, reservationTtlMs: Number.NaN }), /reservationTtlMs/);
  });

  test('rejects a non-positive or non-finite amount', () => {
    const g = guard();
    for (const bad of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      assert.throws(() => g.reserve('x', bad), /amount/i);
    }
  });
});

describe('budget guard: persistence', () => {
  test('a second guard on the same ledger sees the spend', () => {
    const first = guard();
    first.reserve('council', 2);
    const second = guard();
    assert.strictEqual(second.remaining(), 3);
  });

  test('a corrupt ledger starts fresh, marks degraded and refuses new reservations', async () => {
    const file = ledger();
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, '{not json');
    const g = guard();
    assert.strictEqual(g.remaining(), 5);
    assert.strictEqual(g.snapshot().degraded, true);
    const refused = g.reserve('x', 1);
    assert.strictEqual(refused.ok, false);
    assert.strictEqual(refused.degraded, true);
    assert.match(refused.reason, /corrupt/);
    assert.strictEqual(await readFile(file, 'utf8'), '{not json', 'the corrupt ledger must survive a refusal');
    assert.strictEqual(g.reserve('x', 1).ok, false, 'still refused on the next call');
    const overridden = guard({ allowDegraded: true }).reserve('x', 1);
    assert.strictEqual(overridden.ok, true);
  });

  test('a ledger with a negative spent amount is treated as corrupt', async () => {
    await mkdir(path.dirname(ledger()), { recursive: true });
    await writeFile(ledger(), JSON.stringify({ version: 1, spentUsd: -10, reservations: {} }));
    assert.strictEqual(guard().snapshot().degraded, true);
  });

  test('the constructor cap wins over a stale ledger value', async () => {
    await mkdir(path.dirname(ledger()), { recursive: true });
    await writeFile(ledger(), JSON.stringify({ version: 1, limitUsd: 100, spentUsd: 1, reservations: {} }));
    assert.strictEqual(guard({ limitUsd: 5 }).remaining(), 4);
  });

  test('expired reservations are released (a crashed run cannot freeze budget)', async () => {
    const now = 1_000_000_000_000;
    await mkdir(path.dirname(ledger()), { recursive: true });
    await writeFile(
      ledger(),
      JSON.stringify({ version: 1, spentUsd: 0, reservations: { old: { usd: 5, at: now - 3 * 3_600_000 } } }),
    );
    const g = guard({ now: () => now });
    assert.strictEqual(g.remaining(), 5);
    assert.strictEqual(g.reserve('x', 5).ok, true);
  });

  test('a second guard sees the first reservation (lock + reload)', () => {
    const a = guard();
    const b = guard();
    assert.strictEqual(a.reserve('a', 3).ok, true);
    assert.strictEqual(b.reserve('b', 3).ok, false);
  });

  test('writes atomically: valid JSON and no temp file left', async () => {
    const g = guard();
    g.reserve('council', 1);
    const state = JSON.parse(await readFile(ledger(), 'utf8'));
    assert.strictEqual(state.limitUsd, 5);
    assert.strictEqual(Object.keys(state.reservations).length, 1);
    assert.deepStrictEqual(
      (await readdir(path.dirname(ledger()))).filter((f) => f.endsWith('.tmp')),
      [],
    );
  });

  test('works in memory when no statePath is given', () => {
    const g = createBudgetGuard({ limitUsd: 2 });
    g.reserve('x', 1);
    assert.strictEqual(g.remaining(), 1);
  });
});

describe('budget guard: snapshot', () => {
  test('reports limit, spent, reserved and remaining', () => {
    const g = guard();
    const { reservation } = g.reserve('council', 2);
    g.settle(reservation, 0.5);
    g.reserve('team', 1);
    const snap = g.snapshot();
    assert.strictEqual(snap.limitUsd, 5);
    assert.strictEqual(snap.spentUsd, 0.5);
    assert.strictEqual(snap.reservedUsd, 1);
    assert.strictEqual(snap.remainingUsd, 3.5);
    assert.strictEqual(snap.degraded, false);
  });
});
