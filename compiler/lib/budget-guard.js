/**
 * Budget guard for fan-out work (council, team, subagents).
 *
 * Pattern ported from DeskDive's budget/tariff guard (MIT OR Apache-2.0),
 * re-implemented for Rune: reserve before a paid call, settle with the real
 * cost after, and refuse any reservation that would cross the cap.
 *
 * The ledger holds money numbers only. Mutations take an advisory lock and
 * reload the file first, so two fan-out processes cannot overwrite each
 * other's reservations. A corrupt ledger is never silently trusted: the guard
 * reports `degraded` and refuses new reservations unless the caller explicitly
 * opts in. Stale reservations expire after `reservationTtlMs`.
 */

import { randomUUID } from 'node:crypto';
import {
  closeSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  writeSync,
} from 'node:fs';
import path from 'node:path';

const round = (n) => Math.round(n * 1e6) / 1e6;
const EPSILON = 1e-9;
const isAmount = (n) => Number.isFinite(n) && n > 0;
const isAlive = (pid) => {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const DEFAULT_TTL_MS = 2 * 60 * 60 * 1000;
const LOCK_WAIT_MS = 2000;
const LOCK_STALE_MS = 10_000;

/**
 * @param {{ limitUsd: number, statePath?: string, now?: () => number,
 *           allowDegraded?: boolean, reservationTtlMs?: number }} opts
 */
export function createBudgetGuard({
  limitUsd,
  statePath,
  now = Date.now,
  allowDegraded = false,
  reservationTtlMs = DEFAULT_TTL_MS,
} = {}) {
  if (!Number.isFinite(limitUsd) || limitUsd <= 0) {
    throw new Error('limitUsd must be a positive finite number');
  }
  if (!Number.isFinite(reservationTtlMs) || reservationTtlMs <= 0) {
    throw new Error('reservationTtlMs must be a positive finite number');
  }

  let degraded = false;
  let state = loadState();

  function emptyState() {
    return { version: 1, limitUsd, spentUsd: 0, reservations: {} };
  }

  function loadState() {
    degraded = false;
    if (!statePath) return emptyState();
    try {
      const parsed = JSON.parse(readFileSync(statePath, 'utf8'));
      if (
        !parsed ||
        parsed.version !== 1 ||
        !Number.isFinite(parsed.spentUsd) ||
        parsed.spentUsd < 0 ||
        !parsed.reservations ||
        typeof parsed.reservations !== 'object' ||
        Array.isArray(parsed.reservations)
      ) {
        throw new Error('invalid ledger shape');
      }
      const fresh = {};
      for (const [id, r] of Object.entries(parsed.reservations)) {
        if (!r || !isAmount(r.usd) || !Number.isFinite(r.at)) throw new Error('invalid reservation');
        // Expired reservations are dropped: a crashed run must not freeze budget forever.
        if (now() - r.at <= reservationTtlMs) fresh[id] = { role: String(r.role || 'general'), usd: r.usd, at: r.at };
      }
      // The caller's cap wins over a stale one in the file.
      return { version: 1, limitUsd, spentUsd: parsed.spentUsd, reservations: fresh };
    } catch (err) {
      if (err?.code !== 'ENOENT') degraded = true;
      return emptyState();
    }
  }

  function reservedUsd() {
    return round(Object.values(state.reservations).reduce((sum, r) => sum + (Number(r?.usd) || 0), 0));
  }

  function remainingUsd() {
    return round(limitUsd - state.spentUsd - reservedUsd());
  }

  function persist() {
    if (!statePath) return;
    mkdirSync(path.dirname(statePath), { recursive: true });
    const tmp = `${statePath}.${process.pid}.${Date.now()}.tmp`;
    let fd;
    try {
      fd = openSync(tmp, 'w');
      writeSync(fd, `${JSON.stringify(state, null, 2)}\n`);
      fsyncSync(fd);
      closeSync(fd);
      fd = undefined;
      renameSync(tmp, statePath);
    } catch (err) {
      if (fd !== undefined) {
        try {
          closeSync(fd);
        } catch {
          /* ignore */
        }
      }
      try {
        unlinkSync(tmp);
      } catch {
        /* ignore */
      }
      throw err;
    }
  }

  /** Advisory lock around load → mutate → persist (short critical section). */
  function mutate(fn) {
    if (!statePath) {
      state = loadState();
      const result = fn();
      persist();
      return result;
    }
    const lock = `${statePath}.lock`;
    mkdirSync(path.dirname(lock), { recursive: true });
    const deadline = Date.now() + LOCK_WAIT_MS;
    const token = `${process.pid}-${randomUUID()}`;
    let fd;
    for (;;) {
      try {
        fd = openSync(lock, 'wx');
      } catch (err) {
        if (err.code !== 'EEXIST') throw err;
        try {
          const [ownerPid] = readFileSync(lock, 'utf8').split('-');
          const age = Date.now() - statSync(lock).mtimeMs;
          if (age > LOCK_STALE_MS && ownerPid && !isAlive(Number(ownerPid))) {
            unlinkSync(lock);
            continue;
          }
        } catch {
          /* lock vanished between checks */
        }
        if (Date.now() > deadline) throw new Error(`budget ledger is locked: ${lock}`);
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
        continue;
      }
      try {
        writeSync(fd, token);
      } catch (err) {
        // Do not leak the fd or an empty lock if the token write fails.
        try {
          closeSync(fd);
        } catch {
          /* ignore */
        }
        fd = undefined;
        try {
          unlinkSync(lock);
        } catch {
          /* ignore */
        }
        throw err;
      }
      break;
    }
    try {
      state = loadState(); // fresh read under the lock: no lost updates
      const before = JSON.stringify(state);
      const result = fn();
      // A refusal must not rewrite the ledger (e.g. a corrupt file stays intact).
      if (JSON.stringify(state) !== before) persist();
      return result;
    } finally {
      try {
        closeSync(fd);
      } catch {
        /* ignore */
      }
      try {
        if (readFileSync(lock, 'utf8') === token) unlinkSync(lock);
      } catch {
        /* ignore */
      }
    }
  }

  /** Reserve budget before a paid call. Refuses (never throws) past the cap. */
  function reserve(role, usd) {
    if (!isAmount(usd)) throw new Error('amount must be a positive finite number');
    return mutate(() => {
      if (degraded && !allowDegraded) {
        return {
          ok: false,
          degraded: true,
          reason: `budget ledger is corrupt; inspect ${statePath || 'the ledger'} (explicit override: allowDegraded)`,
          remainingUsd: remainingUsd(),
        };
      }
      const remaining = remainingUsd();
      if (usd > remaining + EPSILON) {
        return {
          ok: false,
          degraded,
          reason: `would exceed the $${limitUsd} cap (remaining $${remaining})`,
          remainingUsd: remaining,
        };
      }
      const reservation = { id: randomUUID(), role: String(role || 'general'), usd: round(usd), at: now() };
      state.reservations[reservation.id] = {
        role: reservation.role,
        usd: reservation.usd,
        at: reservation.at,
      };
      return { ok: true, degraded, reservation };
    });
  }

  /** Settle a reservation with the measured cost. */
  function settle(reservation, actualUsd) {
    if (!Number.isFinite(actualUsd) || actualUsd < 0) {
      throw new Error('amount must be a non-negative finite number');
    }
    return mutate(() => {
      const id = reservation?.id;
      if (!id || !state.reservations[id]) throw new Error(`unknown reservation ${id}`);
      delete state.reservations[id];
      state.spentUsd = round(state.spentUsd + actualUsd);
      return snapshot();
    });
  }

  function snapshot() {
    return {
      limitUsd,
      spentUsd: round(state.spentUsd),
      reservedUsd: reservedUsd(),
      remainingUsd: remainingUsd(),
      reservations: Object.entries(state.reservations).map(([id, r]) => ({ id, ...r })),
      degraded,
    };
  }

  return {
    reserve,
    settle,
    remaining: remainingUsd,
    snapshot,
  };
}
