# Property-Based Tests (critical zones)

Example tests check the inputs you thought of. Property tests generate hundreds of inputs and check a rule that must hold for all of them. In **critical zones** — money, auth, crypto, concurrency, state machines, parsers, migrations — a property test is required, not optional.

## When it is required

- The change touches a path listed in `.rune/critical.json` (written by `rune onboard`; hand-edited zones use `"source": "manual"`). completion-gate prints `[Rune critical zones]` when that happens.
- The plan marked the phase `critical: <tag>` (see `skills/plan/references/plan-templates.md`).
- No `critical.json`? Use judgement: if a wrong answer loses money, leaks access or corrupts data, treat it as critical.

## Pick the library already in the project, else

| Language | Library | Minimal shape |
|---|---|---|
| JS/TS | `fast-check` | `fc.assert(fc.property(fc.array(fc.integer()), (xs) => …))` |
| Python | `hypothesis` | `@given(st.lists(st.integers()))` |
| Rust | `proptest` | `proptest! { #[test] fn p(x in 0..1000u64) { prop_assert!(…) } }` |
| Go | `pgregory.net/rapid` (or `testing/quick`) | `rapid.Check(t, func(t *rapid.T) { … })` |
| Java/Kotlin | `jqwik` | `@Property void p(@ForAll int x)` |

Adding the dev dependency is part of the task. If the project forbids new dependencies, write a seeded random loop over ≥200 generated cases instead and say so.

## Properties that find real bugs

| Zone | Property |
|---|---|
| money | `sum(split(total, n)) === total`; refund ≤ charge; no negative balances; rounding never creates or loses a cent |
| auth | a denied principal stays denied under any permission order; token verify(sign(x)) === x and verify(tamper(sign(x))) fails |
| crypto | decrypt(encrypt(m)) === m; ciphertexts of equal messages differ (nonce); wrong key always fails |
| concurrency | the final state equals some serial order of the same operations; a counter under N parallel increments equals N |
| state machine | from any reachable state, every event leads to a declared state; terminal states accept no events |
| parser | parse(print(x)) === x; malformed input returns an error, never throws or hangs |
| migration | down(up(db)) keeps every row; up on an already-migrated db is a no-op or a clear error |

Also add **runtime invariant assertions** at the boundary (`assert(balance >= 0)`, `invariant(state in STATES)`) so production fails loudly instead of quietly.

## Rules

1. Keep the library default run count or raise it. Lowering `numRuns` / `max_examples` / `cases` is flagged HIGH by the test-integrity gate (`property-runs-reduced`).
2. Do not replace a property with examples — flagged HIGH (`property-removed`).
3. A pinned seed (`seed:`, `@seed`, `derandomize=True`) is for reproducing a failure locally. Turn the shrunk counter-example into a named example test, then remove the seed (`property-seed-pinned` warns).
4. A property that cannot fail is worthless: break the implementation once on purpose and watch it go red.
5. Bound generator sizes so the suite stays fast (`fc.array(…, { maxLength: 50 })`), not the run count.
