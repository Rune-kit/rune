# Plan — Seven Engineering Layers for Coding Agents (audit + upgrade plan)

> Status: PLAN ONLY — nothing here is implemented yet.
> Audited: Free `master` @ a9c1f7f (v2.36.0), Pro `master` @ a10f818, Business `master` @ b9637e6 — 2026-12-09.
> Frame: the "7 layers" argument — invest in layers 1–6 (the environment the agent works in) before
> orchestration; leave layer 7 (agent judgment) for what layers 1–6 cannot verify.
> **Hard rule for this plan: NO new Rune skills.** Every item deepens an existing skill, pack, hook,
> or CLI mode.

## TL;DR

Rune is strongest exactly where the argument says to invest *last*: layer 7 (rules, skills, prompts,
review) plus mesh orchestration. Layers 1–6 are mostly **instructed** (the SKILL.md tells the agent
to run tsc/lint/tests) rather than **enforced** (a hook or CLI runs the tool and blocks). Two real,
enforced assets already exist and are the foundation of this plan:

- `rune verify --integrity / --junk / --lints` (`compiler/lib/test-integrity.js`, `junk-match.js`,
  `verify-lints.js`), wired into the preflight/sentinel gates by `compiler/commands/hook-dispatch.js`
  (`runVerifyGates`) and blocking under the `strict` preset. It detects test weakening (assert removed,
  `.skip`, loosened matchers, snapshot drift, frozen paths).
- `pre-tool-guard` (privacy mesh) and `secrets-scan` — real exit-2 blocks.

Everything else that sounds like a gate is a prompt. The biggest single lie-by-name:
**the completion-gate Stop hook does not run any check** — it counts `git status --porcelain` lines and
prints a reminder (`hook-dispatch.js` `completionGate()`), advisory in both presets.

## Depth legend

| Depth | Meaning |
|---|---|
| **E** enforced | A hook/CLI runs a real tool or analyzer and can block (exit 2) — at least under `strict` |
| **R** runs-advisory | A hook/CLI runs a real tool but only warns |
| **I** instructed | SKILL.md / PACK.md tells the agent to do it; nothing checks it was done |
| **—** absent | No meaningful coverage |

## 1. Inventory → layer map (Free)

### 1a. Hooks and gates

| Component | Evidence | Layer(s) | Depth | Notes |
|---|---|---|---|---|
| preflight → `pre-tool-guard` (privacy mesh) | `hooks/pre-tool-guard/index.cjs`, `hook-dispatch.js` `BLOCKING_SKILLS` | 6 (sandbox-ish) | E | Blocks key/cert reads+edits. Not code quality. |
| sentinel → `secrets-scan` on `git commit` | `hooks/secrets-scan/index.cjs` (`process.exit(2)`) | 2 | E | Secrets only. |
| verify gates on preflight/sentinel (integrity, junk, lints) | `hook-dispatch.js` `runVerifyGates`, `compiler/lib/test-integrity.js` (13 rules) | 3, 6 | E (strict) / R (gentle) | Best asset. Anti test-weakening. |
| completion-gate (Stop) | `hook-dispatch.js` `completionGate()` | 6 | R (git status only) | Runs no tests/typecheck/lint. Advisory in both presets ("a blocking Stop hook loops"). |
| dependency-doctor (PostToolUse) | `hook-dispatch.js` `dependencyGate()` | 2 | R (reminder) | Prints "reinstall lockfile". |
| quarantine | `hooks/quarantine/index.cjs` | 7 | R | Prompt-injection notice. |
| typecheck (plugin hooks.json, PostToolUse) | `hooks/typecheck/index.cjs` | 2 | R, **possibly no-op** | TS only, `async: true`, never blocks. Reads `process.env.CLAUDE_TOOL_INPUT` — other hooks read stdin (`hooks/lib/hook-stdin.cjs`); if the runtime only sends stdin this hook exits at the `.ts` check every time. Only registration is tested (`scripts/__tests__/hooks.test.js:431`), no behavior test. |
| auto-format | `hooks/auto-format/index.cjs` | 1 | R, possibly no-op | Same `CLAUDE_TOOL_INPUT` issue; Prettier only. |
| context-watch, pre-compact, session-start, post-session-reflect, metrics-collector, intent-router | `hooks/*/index.cjs` | 7 / meta | R | Context & telemetry, not engineering checks. |
| Presets | `compiler/commands/hooks/presets.js` | — | — | `gentle` is the default in adapters (`opencode-artifacts.js`), so in the default install *nothing* about code quality blocks. |

### 1b. CLI

| Command | Evidence | Layer | Depth | Notes |
|---|---|---|---|---|
| `rune verify --integrity/--junk/--lints/--reflect` | `compiler/commands/verify.js` | 3, 2, 6 | E | `--reflect` turns recurring review findings into lint rules — good layer 7→2 promotion. |
| `rune verify --oracle` | `compiler/lib/verify-oracle.js` | 3 (differential) | E | Candidate vs reference command/URL/corpus. Under-used by skills. |
| `rune build --reproduce` | `compiler/lib/reproduce.js` | 6 (reproducible build) | E | Rune's **own** compiled output only, not user projects. |
| `rune doctor` | `compiler/doctor.js` | 6 | E | Validates Rune install/mesh, not the user's codebase health. |
| `rune hooks install/status/drift` | `compiler/commands/hooks/*` | 6 | E | Plumbing. |
| — | — | 1, 4, 5 | — | No CLI touches dead code, strictness, formal specs, or runtime. |

### 1c. Core skills (67) — grouped by the layer they actually serve

| Layer | Skills (depth) | Evidence |
|---|---|---|
| 1 Codebase Shape | rescue, surgeon, safeguard (characterization tests), improve-architecture, autopsy, audit, onboard (**R**: `skills/onboard/scripts/detect-invariants.js` emits candidate INVARIANTS.md), scaffold — all **I** otherwise | dead-code mentioned only in `autopsy/references/repo-analysis-patterns.md`, `audit/references/phase-checklists.md`, `ui/skills/react-health.md`; no tool is run; no strict-type ratchet anywhere |
| 2 Static Analysis | verification (**I**: lint → tsc/mypy → test → build, `skills/verification/SKILL.md` Phase 2–5), sast (**I**: ESLint/Semgrep/Bandit/Clippy), hallucination-guard (**I**), dependency-doctor, sentinel, preflight | Only secrets/privacy are E. Type checking is never enforced. |
| 3 Testing | test (**I**, plus E via integrity gate: TDD, RED-must-fail, vertical-slice gate, `references/test-types.md` 4 layers unit/integration/true-backend/E2E), browser-pilot (Playwright), converge, debug (`references/feedback-loop-ladder.md` rung 7 "property/fuzz loop") | `rg` across skills: **0** mentions of mutation testing (Stryker/mutmut/cargo-mutants); property-based/fuzz only in `extensions/security/skills/pentest-patterns.md` and the debug ladder |
| 4 Formal Methods | — | `rg -w 'TLA\+|Z3|Coq|Dafny|Alloy|SMT|model checking'` over skills+packs: **0 hits** |
| 5 Runtime | deploy (**I**: rollback plan WARN, health check; `references/observability.md`), watchdog (**I**: HTTP/latency post-deploy), incident (**I**), logic-guardian (**I**, protects load-bearing logic from edits — not runtime), perf (**I**) | invariants in Rune mean "agent memory rules" (`.rune/INVARIANTS.md`), not runtime assertions. Canary only in deploy + `saas/feature-flags` pack |
| 6 Feedback Loop | completion-gate (**I** + R hook), verification (**I**), constraint-check (**I**), scope-guard (**I**), worktree (sandbox-ish, **I**), team | Claim discipline in `completion-gate/references/claim-discipline.md` is excellent prose, but enforcement is the agent grading itself |
| 7 Agent Judgment | skill-router, cook, plan, ba, brainstorm, adversary, council, review, review-intake, preflight, problem-solver, sequential-thinking, context-*, session-bridge, journal, neural-memory, integrity-check, quarantine, … | The bulk of the mesh |
| (non-engineering) | marketing, launch, slides, video-creator, asset-creator, design, diagram, doc-processor, docs, trend-scout, research, docs-seeker, mcp-builder, graft, git, db, retro | Neutral for this audit |

### 1d. Free packs (14)

| Pack | Layer relevance | Depth |
|---|---|---|
| security (owasp-audit, pentest-patterns w/ fast-check/hypothesis fuzz setup, supply-chain, …) | 2, 3 | I |
| devops (ci-cd, monitoring, chaos-testing, infra-as-code, …) | 5, 6 | I |
| saas (feature-flags incl. canary) | 5 | I |
| analytics (ab-testing, data-validation) | 5 | I |
| ui (react-health incl. dead code, web-vitals, a11y-audit) | 1, 5 | I |
| backend, ai-ml (code-sandbox), trading (experiment-loop), ecommerce, mobile, chrome-ext (cws-preflight), gamedev, content, zalo | mostly 7 (domain knowledge) | I |

### 1e. Rune's own repo engineering (dogfooding)

| Item | Evidence | Verdict |
|---|---|---|
| CI | `.github/workflows/ci.yml`: biome lint, `node --test` ~100 test files w/ c8, `doctor`, Node 18/20/22, real Grok CLI compat job, Windows release job; `e2e-serve.yml` | Strong layer 6 |
| Types | Plain JS ESM, no `tsconfig/jsconfig`, no `// @ts-check` in `compiler/lib` | Layer 1–2 gap in Rune itself |
| Coverage | c8 runs, **no threshold** | Weak |
| Mutation | none (even `test-integrity.js`, 1,475 lines of rules, has no mutation run) | Gap |
| Behavior evals | `evals/` — 7 cases (converge×2, preflight×2, verification×3), `scripts/run-evals.js` | Real headless runs, but **not in CI**, 1 run per case, grading = transcript markers (`must`/`mustNot`) |

### 1f. README benchmark vs layer 6

`README.md` lines 57–79: "10 standardized tasks … each task run **once** without and once with Rune;
correctness checked by **pattern-based** evaluation."

- **N = 1 per arm.** LLM agent runs routinely vary ±10–30% in tokens/time run-to-run, so the headline
  −16% tokens average (and several ±12% rows) is inside noise. No variance/CI reported.
- **Correctness delta is zero**: 9 tasks ✅→✅, 1 task ❌→❌. On the only metric layer 6 cares about,
  the benchmark shows no gain — and it can't, because pattern grading checks for strings, not behavior.
- **Not reproducible**: the task fixtures, prompts and grader are not in the repo (no bench script in
  `scripts/`); ROADMAP.md:89 still lists re-running per platform.
- **Layer-6 grade of the benchmark itself: 1/5.** It's a cost demo, not an eval.

## 2. Scores per layer (0–5)

"Free+Pro" and "Free+Pro+Business" mean what a paying user gets **for coding work**.

| # | Layer | Free | Free+Pro | Free+Pro+Business | Concrete gaps |
|---|---|---|---|---|---|
| 1 | Codebase Shape | 2 | 2 | 2 | No dead-code/old-API sweep tool run; no strict-type ratchet; onboard detects invariants but not dead code/deprecated APIs |
| 2 | Static Analysis | 2 | 2 | 2 | Typecheck never blocks, TS-only, async, possibly no-op (stdin vs env); lint is prompt-only; no import/export (unused export, circular) check |
| 3 | Testing | 3 | 3 | 3 | Good TDD + anti-weakening enforcement; zero mutation testing; property/fuzz only in security pack + debug ladder |
| 4 | Formal Methods | 0 | 0 | 0 | Nothing; no "critical module" concept to decide where formal effort pays off |
| 5 | Runtime | 1.5 | 2 | 2 | No assertion/invariant-in-code requirement; canary/flags only in saas pack; watchdog is HTTP pings; Pro data-pipeline quality gates are the only BLOCK-style runtime checks |
| 6 | Feedback Loop | 2 | 3 | 3 | completion-gate runs nothing; evals out of CI, N=1, marker-graded; benchmark N=1 pattern-graded. Pro autopilot adds per-phase regression check + headless runner exit codes + loop-circuit-breaker (exit 2) |
| 7 | Agent Judgment | 4.5 | 4.5 | 4.5 | Strong. Risk is the inverse: judgment is used where layers 1–6 could verify |

Business adds nothing to layers 1–6 for a coding user (its 4 packs and 4 orchestrators are finance /
legal / HR / enterprise-search). Its *own* repo is well engineered (calculator tests, `freshness.mjs`,
`install-smoke.mjs --strict`, Console tests) — useful as a dogfood pattern, not as user-facing coverage.

## 3. Pro verdict

Pro cannot cover these gaps by itself: 7 of its 9 packs (growth, media, personal-brand, sales, support,
vietnam, ecommerce) are business/marketing, and the engineering-relevant parts are only `skills/autopilot`
(+ `scripts/autopilot-runner.mjs`), `hooks/loop-circuit-breaker`, `skills/council-cockpit` and
`pro-data-science` (data-pipeline quality gates, statistical-testing, ml-evaluation). Those parts are worth
deepening — autopilot is the natural *consumer* of real gates, council-cockpit is the right place for
judgment that can't be mechanized, statistical-testing can power eval significance — but the layer 1–6
baseline must live in Free.

**Placement principle.** Put every *check that makes a single change trustworthy* in Free (CLI + hooks +
core skills): it is the substance behind Free's "disciplined, evidence before done" promise and it is MIT
code anyway. Gate in Pro what is **unattended, multi-model, or budget-heavy**: autopilot making the gates
mandatory per phase, mutation/fuzz budgets on every phase, council review of specs/properties,
cross-platform eval dashboards. Business: no coding items; optional dogfood (property tests on its
calculators).

## 4. Upgrade plan

Effort: S ≤ 1 day · M 2–4 days · L 1–2 weeks. Every item names how CI proves it.

### P0 — make the existing promises true (Free)

**P0-1 · completion-gate actually runs the project's checks** — Free · L
- Target files: new `compiler/lib/verify-checks.js`; `compiler/commands/verify.js` (`--checks` mode);
  `compiler/commands/hook-dispatch.js` (`completionGate`); `compiler/commands/hooks/presets.js`;
  `skills/completion-gate/SKILL.md`; `skills/verification/SKILL.md`; adapters for codex/cursor/opencode.
- Behavior: detect checks from the project (package.json `typecheck|lint|test` scripts, else `tsc --noEmit`
  if tsconfig; pyproject → ruff/mypy/pytest; go → `go vet`+`go test`; Cargo → `cargo clippy`+`cargo test`;
  override in `.rune/checks.json`). Cache by `git write-tree` hash so an unchanged tree never re-runs.
  Each result records the instrument size (tests collected, files linted) — "0 of 0" is FAIL, matching
  verification's own rule.
- Stop behavior: `strict` → if checks are red and the tree changed since the last red run, return a
  block with the failing output summary; if `stop_hook_active` is set or the same tree already failed
  once, downgrade to advisory (no loop). `gentle` → advisory with the real results (not just a count).
- Acceptance: on a fixture with a failing test, strict Stop blocks exactly once, then allows with an
  advisory; green fixture passes silently; gentle never blocks; outcomes land in
  `.rune/metrics/gate-outcomes.jsonl` with check names and counts.
- CI: `compiler/__tests__/verify-checks.test.js` (node fixture red/green, cache hit, loop guard, 0-collected
  → FAIL); python fixture runs when `python3 -m pytest` exists on the runner (Ubuntu has it).

**P0-2 · Fix and generalize the write-time typecheck hook** — Free · M
- Target files: `hooks/typecheck/index.cjs`, `hooks/auto-format/index.cjs`, `hooks/metrics-collector/index.cjs`
  (read stdin via `hooks/lib/hook-stdin.cjs`, env as fallback), `scripts/__tests__/hooks.test.js`.
- Behavior: read the tool payload from stdin; support TS (tsc, incremental), Python (pyright/mypy when
  configured), Go (`go vet` on the package); scope output to the edited file's errors; deliver as
  `additionalContext` so the model actually sees it. Stays advisory (PostToolUse) — blocking belongs to P0-1.
- Acceptance: a test pipes a Claude-shaped PostToolUse JSON on stdin with a TS fixture containing an error
  → output includes `error TS`; same payload via env still works; non-TS file is a no-op.
- CI: new behavior cases in `scripts/__tests__/hooks.test.js` (tsc is already a devDependency candidate; add
  `typescript` as devDependency if missing).

**P0-3 · Critical-module tagging drives everything downstream** — Free · M
- Target files: `skills/onboard/scripts/detect-invariants.js` (new bucket: critical zones — money/payments,
  auth/session/crypto, concurrency/locks/queues, state machines, parsers/deserializers, migrations) →
  `.rune/critical.json`; `skills/plan/SKILL.md` + `skills/plan/references/plan-templates.md` (each phase lists
  touched critical tags); `skills/cook/SKILL.md` Phase 2/3/5 (critical tag ⇒ property tests required, runtime
  invariant required, formal note optional); `skills/logic-guardian/SKILL.md` reads the same file.
- Acceptance: detector run on a fixture with `src/payments/`, a reducer and a `Mutex` emits three tagged
  zones with file globs; plan template validator requires a `critical:` line per phase.
- CI: extend the onboard script tests in `scripts/__tests__/`; `scripts/validate-skills.js` checks the new
  required plan section exists.

**P0-4 · test skill: property-based tests for critical/pure code** — Free · M
- Target files: `skills/test/SKILL.md`, new `skills/test/references/property-based.md` (fast-check,
  Hypothesis, proptest, Go `rapid`/`testing/quick`; how to state properties: round-trip, idempotence,
  invariants, oracle/differential via `rune verify --oracle`, metamorphic), `compiler/lib/test-integrity.js`
  (new rules: `numRuns`/`max_examples` reduced, property replaced by example, seed pinned to hide failure).
- Acceptance: test skill requires ≥1 property per critical-tagged pure function; integrity analyzer flags
  `fc.assert(..., { numRuns: 1000 })` → `numRuns: 1` as weakening.
- CI: unit tests for the new integrity rules; new eval case `evals/test/property-required/` (fixture with a
  money-rounding function; grader runs the hidden test suite — see P0-5).

**P0-5 · Real eval harness + honest benchmark** — Free · L
- Target files: `scripts/run-evals.js` (`--runs N`, default 3; report pass@1, pass^k, mean±sd tokens/time),
  `expected.json` gains `grade: { cmd, hiddenTests }` — hidden tests are copied in *after* the agent finishes
  and the verdict is the exit code, markers become secondary; `evals/bench/` commits the 10 README tasks
  (fixtures + hidden tests + prompts); `evals/results/*.jsonl`; `scripts/bench-report.mjs` regenerates the
  README table (N, sd, correctness delta); `.github/workflows/evals.yml` (`workflow_dispatch` + weekly cron,
  needs a model API secret — **Nam's step**).
- Acceptance: README method line states N and grading by hidden tests; a task only counts as improved if
  the with-Rune pass rate beats without-Rune across runs; harness reproducible from a clean checkout.
- CI (no LLM, every PR): a `grader-selftest` job runs each case's grader against a committed known-good and
  known-bad solution — the grader must pass the first and fail the second (proves the instrument can fail).

### P1 — deepen layers 1, 2, 3, 5 (Free unless noted)

| ID | Item | Target files | Acceptance | Effort | Placement | CI proof |
|---|---|---|---|---|---|---|
| P1-1 | Diff-scoped mutation testing: `rune verify --mutation --base <ref>` wraps Stryker / mutmut / cargo-mutants / go-mutesting when installed; reports surviving mutants on changed lines; strict completion-gate requires a score threshold **only on critical-tagged files** | `compiler/lib/verify-mutation.js`, `verify.js`, `skills/test/SKILL.md`, `skills/verification/SKILL.md`, `skills/completion-gate/SKILL.md` | Fixture with a test that never asserts the branch → surviving mutant reported; absent tool → SKIP with install hint, never fake PASS | L | Free CLI; Pro runs it per autopilot phase | Tests with a tiny built-in JS mutator fallback (operator swap on changed lines) so CI needs no Stryker |
| P1-2 | Fuzz harnesses for parsers/input boundaries (`go test -fuzz`, Jazzer.js, atheris, cargo-fuzz) | `skills/test/references/property-based.md` (fuzz section), `skills/debug/references/feedback-loop-ladder.md`, `extensions/security/skills/pentest-patterns.md` cross-ref, `skills/verification/SKILL.md` (short fuzz budget when a fuzz target exists) | Parser-tagged critical zone ⇒ test skill emits a fuzz target; verification runs it with a time budget | M | Free | `scripts/validate-skills.js` section checks + eval case with hidden fuzz-found bug |
| P1-3 | Dead code & outdated API sweep: knip/ts-prune, vulture, staticcheck `U1000`, cargo-udeps; deprecated-API rules in `review/references/rules/*`; ratchet `.rune/ratchet.json` (count may not grow) | `skills/onboard`, `skills/rescue`, `skills/autopsy`, `skills/audit` (SKILL + references), `compiler/lib/verify-lints.js` (`--deadcode` source) | rescue/onboard produce a dead-code report with tool output; ratchet fails when the diff adds unused exports | M | Free | verify-lints tests with fixture of unused export |
| P1-4 | Strictness ratchet ("type integrity"): flag `strict:false`, removed `noImplicitAny`, new `any`/`@ts-ignore`/`# type: ignore`/`eslint-disable` in the diff | `compiler/lib/test-integrity.js` (sibling analyzer `type-integrity`), `hook-dispatch.js` `runVerifyGates`, `skills/onboard` (records baseline strictness) | strict preset blocks an Edit that flips `strict` off; gentle warns | M | Free | unit tests mirroring test-integrity's |
| P1-5 | Runtime layer in cook/deploy/watchdog: critical-tagged code must carry invariant assertions (`tiny-invariant`, `assert`, `debug_assert!`) and boundary logs/traces; deploy requires a flag/canary + kill-switch plan when critical zones changed; watchdog compares error-rate/latency before vs after from a metrics endpoint | `skills/cook/SKILL.md` Phase 4, `skills/deploy/SKILL.md` + `references/observability.md`, `skills/watchdog/SKILL.md`, `skills/incident/SKILL.md`, `extensions/saas/skills/feature-flags.md`, `extensions/devops/skills/monitoring.md` | converge/preflight eval fixture with a critical function lacking invariants → flagged; deploy refuses "done" without rollback+flag plan when critical touched | M | Free | eval grader self-test + validate-skills sections |
| P1-6 | Expand behavior evals to the gate skills (completion-gate, test, verification, cook) with hidden-test grading | `evals/<skill>/…` | ≥ 12 cases, each seeded from a real failure | M | Free | grader-selftest job (P0-5) |
| P1-7 | Dogfood in Rune itself: `// @ts-check` + `tsc --noEmit --checkJs` over `compiler/lib` and `hooks/`; c8 threshold; mutation run on `compiler/lib/test-integrity.js` | `jsconfig.json`, `package.json` scripts, `.github/workflows/ci.yml` | CI fails on type errors in the checked dirs and on coverage < agreed floor | M | Free (repo-internal) | the CI job itself |
| P1-8 | Make strict the recommended path: `rune setup` explains presets; `rune doctor --hooks` reports "gentle bypassed N would-be blocks in 7 days" from `gate-outcomes.jsonl` | `compiler/commands/setup.js`, `compiler/commands/hooks/status.js` | Report shows counts per gate | S | Free | unit test on a sample jsonl |

### P2 — formal methods, simulation, observability feedback

| ID | Item | Target files | Acceptance | Effort | Placement | CI proof |
|---|---|---|---|---|---|---|
| P2-1 | Formal checks where they pay: concurrency/distributed/state-machine tags ⇒ plan + adversary propose a TLA+/PlusCal model; money/arithmetic invariants ⇒ Z3 (`z3-solver`) script; cheaper default = fast-check model-based testing. `rune verify --formal` runs `.rune/formal/*.tla` (TLC) and `*.smt2`/`*.z3.py` when the tools exist and records evidence | `skills/plan`, `skills/adversary`, `skills/logic-guardian`, `skills/test/references/property-based.md` (model-based), new `skills/plan/references/formal-methods.md`, `compiler/lib/verify-formal.js` | Fixture TLA+ spec with a known deadlock → TLC reports it; Z3 fixture finds a rounding counterexample; tools absent → SKIP, never PASS | L | Free runner; Pro: council-cockpit reviews whether the spec matches the code | Separate CI job installs Java + tla2tools.jar and `pip install z3-solver` |
| P2-2 | Deterministic simulation/replay: debug ladder trace-replay rung becomes a recipe (record inputs at boundaries, replay in tests); chaos-testing pack links to it | `skills/debug/references/feedback-loop-ladder.md`, `extensions/devops/skills/chaos-testing.md` | Eval case where the bug only reproduces from a recorded trace | M | Free | eval grader |
| P2-3 | Observability as evidence: watchdog pulls Prometheus/OTel numbers into the completion-gate evidence for deploy tasks | `skills/watchdog`, `skills/completion-gate`, `skills/deploy` | Post-deploy "done" requires a before/after metric artifact | M | Free | eval case with a fake metrics endpoint |
| P2-4 | Cross-platform benchmark (ROADMAP:89) on the P0-5 harness: Claude Code, Codex, Grok Build | `evals/bench`, `scripts/bench-report.mjs` | Per-platform table with N and sd | M | Free numbers; Pro dashboard | evals.yml matrix |

### Pro-specific items (detailed in Pro's `.rune/plan-seven-layers.md`)

- Pro-P0: autopilot uses `rune verify --checks` as a hard per-phase gate (no self-review-only passes);
  runner exits 20 (blocked) on red checks; loop-circuit-breaker counts consecutive red-check cycles.
- Pro-P1: autopilot runs diff-scoped mutation on critical files per phase; council-cockpit judges whether
  properties/specs are meaningful (layer 7 only where 1–6 can't decide); rune-pulse shows gate outcomes live;
  statistical-testing supplies significance for eval comparisons; data-pipeline quality gates generated from
  critical tags (pandera / Great Expectations).
- Pro-P2: autopilot headless runner in an isolated worktree/container with a pinned toolchain; nightly
  multi-platform evals.

### Business

No coding items. Optional dogfood: property tests for `vn_payroll.py`, `vn_tax_estimate.py`,
`withholding_decision.py` (monotonic brackets, non-negative net pay, round-trip gross↔net) in Business CI.

## 5. Order of work

1. P0-2 (small, fixes a likely silent no-op) → P0-1 (the flagship) → P0-3 → P0-4 → P0-5.
2. Release P0 as one minor version; README method + table regenerated from the harness in the same release.
3. P1 in two waves: (P1-1, P1-4, P1-8) then (P1-2, P1-3, P1-5, P1-6, P1-7).
4. P2 after P1 ships and the eval harness shows the P0/P1 effect.

## 6. Non-goals

- No new skills (hard rule). No new orchestration layers.
- No paid external services required for any Free check; every runner degrades to SKIP-with-reason, never to a fake PASS.
