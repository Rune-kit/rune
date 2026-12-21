# Budget guard

Fan-out skills (council, team, subagent swarms) spend money once per spawned call. The guard makes that spend explicit: reserve an estimate before a paid call, settle with the measured cost after, and refuse anything that would cross the cap.

## API

```js
import { createBudgetGuard } from '@rune-kit/rune/compiler/lib/budget-guard.js';

const guard = createBudgetGuard({
  limitUsd: Number(process.env.RUNE_BUDGET_USD || 5),
  statePath: '.rune/cache/budget/<session>.json', // omit for memory-only
});

const r = guard.reserve('council', 0.8); // estimate for one voice
if (!r.ok) throw new Error(r.reason); // never start a paid call without a reservation
// … run the voice …
guard.settle(r.reservation, measuredUsd);

guard.remaining(); // dollars left (cap - spent - reserved)
guard.snapshot(); // { limitUsd, spentUsd, reservedUsd, remainingUsd, reservations, degraded }
```

## Rules

1. Reserve **before** every paid call; refuse (do not catch-and-ignore) when `ok: false`.
2. Settle with the measured cost, never the estimate. A failed voice settles with `0` or its measured partial cost. An unsettled reservation expires after `reservationTtlMs` (default 2 h) — a run must finish inside that TTL or it can be double-booked.
3. The cap is `RUNE_BUDGET_USD` (default **$5 per session**). Raise it deliberately for a big council, not silently.
4. The ledger stores money numbers only: `{ version, limitUsd, spentUsd, reservations }` under `.rune/cache/budget/`.
5. Mutations take an advisory lock (`<ledger>.lock`) and reload the ledger first, so parallel fan-out cannot lose a reservation.
6. Check `snapshot().degraded`: a corrupt ledger refuses new reservations until it is inspected (or the caller passes `allowDegraded`).

## Failure semantics

| Situation | Behaviour |
|---|---|
| Ledger missing | Fresh state, not degraded |
| Ledger corrupt | Fresh state, `degraded === true`, `reserve` refuses with a reason |
| `allowDegraded: true` | The caller accepts the risk and may reserve anyway |
| Ledger unwritable | The reservation throws: untracked spend is refused (fail closed) |
| Ledger locked > 2 s | The reservation throws (fail closed) |
| Cap exceeded | `reserve` returns `{ ok: false, reason, remainingUsd }` |
| Invalid amount | Throws (a programming error, not a budget verdict) |

## Why not auto-charge?

The guard cannot know what a provider charges until the call returns. It enforces a ceiling, not accounting: reserve the worst case, settle the real cost, and the next reservation sees the truth.
