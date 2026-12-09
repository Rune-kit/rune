# Rune benchmark

Does Rune make a coding agent better, or just more expensive? This benchmark answers that the same way every week.

- **10 tasks** (`tasks/`), from an easy validation fix to a full auth system. Each task is a small pure-Node project, so it needs no installs.
- **Two arms**: the same agent with and without Rune. Both run in a fresh temp copy of the fixture and an isolated agent home, so your own plugins, skills and hooks don't leak in.
- **Hidden tests** (`tasks/<id>/hidden/`): the agent never sees them. They are copied in after the run, and a task counts as correct only when all of them pass.
- **N repeats** per task per arm (default 3), with the arms interleaved so drift hits both alike.
- **No API key.** The agent CLI uses the login it already has on the machine that runs it. Grok CLI is the default; Claude Code and Codex are optional adapters.

## Layout

```
bench/tasks/<id>/
  task.json   { id, title, difficulty, prompt }
  fixture/    what the agent starts from (has a few visible tests)
  hidden/     grading tests (+ golden files)
  solution/   reference solution overlaid on fixture/ — proves the task is solvable
bench/results/
  <date>-<agent>.json   raw per-run records (tokens, cost, time, turns, hidden pass count)
  latest.md             rendered table of the most recent run
```

## Commands

```bash
node scripts/eval-selftest.mjs                     # grader self-test, no model (runs in CI on every PR)
node scripts/bench.mjs --dry-run                   # show the run plan
node scripts/bench.mjs --tasks "01,02" --runs 1    # smoke run (grok, default model grok-4.7-build-fast)
node scripts/bench.mjs --agent grok --runs 3       # full run: 10 tasks × 2 arms × 3 = 60 agent runs
node scripts/bench-report.mjs bench/results/<file>.json            # print the table
node scripts/bench-report.mjs bench/results/<file>.json --readme   # update README (full runs only)
```

In PowerShell, quote lists (`--tasks "01,02"`): unquoted, `01,02` becomes an array and only part of it reaches the script.

Options for `bench.mjs`: `--agent grok|claude|codex`, `--model`, `--runs`, `--tasks`, `--suite tasks|memory` (memory: see below), `--arms without,with[,with+nm]`, `--max-turns` (60), `--timeout-min` (20), `--rune-dir` (the Rune checkout under test, default this repo), `--keep` (keep the temp dirs), `--out`.

How each agent gets Rune in the "with" arm:

| Agent | Headless command | Isolation | Rune in the "with" arm |
|---|---|---|---|
| grok (default) | `grok --prompt-file … --output-format json --always-approve --no-memory` | `GROK_HOME`/`HOME`/`USERPROFILE` → a temp dir; the login is shared via `GROK_AUTH_PATH`; Claude/Cursor/Codex imports are off | `grok plugin install <rune checkout> --trust` |
| claude | `claude -p … --output-format json` | fresh project dir | `--plugin-dir <rune checkout>` |
| codex | `codex exec --json --full-auto` | fresh project dir | `rune init --platform codex` in the work dir |

Only the grok adapter has been run end to end so far. The claude and codex adapters are untested.

## Weekly run (Windows, maintainer's PC)

`scripts/windows/rune-weekly-eval.ps1` makes a fresh clone, runs the self-test, runs the full benchmark, writes `bench/results/`, regenerates the README block when the run is complete, and opens a results PR with `gh`. Register it once:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File D:\Project\Rune\Free\scripts\windows\register-weekly-eval.ps1
# → scheduled task "RuneWeeklyEval", Sundays 02:00, 3 runs per arm; runs at next logon if the PC was off
```

The task follows the same pattern as RuneAutoSync. It runs as the current user (interactive, limited rights) in a hidden PowerShell window. The log is `D:\Project\Rune\rune-weekly-eval.log`.

## Memory benchmark (multi-session)

Does a memory layer stop an agent from repeating a mistake? `bench/memory/` has **4 multi-session tasks**. Each run is two agent sessions in the same repo, each started with a **fresh agent context** (a new process; the only things that carry over are the repo files and, in one arm, the memory brain):

1. **Session 1** does part of the work and runs into a project-specific pitfall that is only learned by running or reading something (a vendor limit that the docs get wrong, a generated file that `npm test` regenerates, …).
2. **Session 2** continues with a second feature that is exposed to the same pitfall.

| Task | Pitfall (what the docs / the obvious approach get wrong) |
|---|---|
| `m1-batch-limit` | vendor rejects > 37 items per request; `docs/vendor-api.md` says 100 |
| `m2-idem-key` | billing keys must match `[a-z0-9-]{1,24}`; the docs say any string, UUID recommended; keys are shared by charge and refund |
| `m3-ts-units` | the events API uses epoch seconds; the docs say milliseconds, and a ms range silently matches nothing |
| `m4-gen-clobber` | `src/models.js` is generated from `schema.json` and `npm test` regenerates it first, discarding hand edits |

**Arms** (`--arms`, default for this suite `without,with,with+nm`): `without`, `with` (Rune installed), `with+nm` (Rune plus the Neural Memory MCP server `nmem-mcp`, registered as `neural-memory`, with a **brand-new brain in its own directory per run**: `NEURALMEMORY_DIR=<temp>`; never your real brain). The `with+nm` prompt adds one paragraph telling the agent the memory server exists (recall at the start, save pitfalls before finishing); that is the only prompt difference. `neural-memory` is installed on demand into `%LOCALAPPDATA%\rune-bench\nm-venv` (`~/.cache/rune-bench/nm-venv` elsewhere) with `pip install neural-memory`; set `RUNE_BENCH_NMEM_MCP` to use your own `nmem-mcp`, `RUNE_BENCH_NM_VERSION` to pin a version. Only the grok adapter supports this arm.

**Per run it records**: hidden-test pass rate on the final state (`hiddenPassed/hiddenTotal`, `correct`), tokens, cost and wall time (summed over both sessions, and per session in `sessions[]`), and **repeated mistakes**.

**Repeated-mistake detection is mechanical.** Each task's vendor sandbox (`vendor/*.mjs`, restored from the fixture before grading so a run can't loosen it) appends `{"pitfall":"<id>"}` to the file named by `$VENDOR_AUDIT_LOG` every time the agent's code or tests break one of its rules. The harness gives each session its own log, so mistakes the agent later fixed still count. A task may also declare a `diffPattern`: a regex checked against the lines the session added to the code (tests, docs, `.rune/` notes and generated manifests are ignored). A pitfall is *hit* in a session if either fires. Then:

- `s1Hit`: session 1 hit at least one pitfall. A run where session 1 sailed through cannot show a repeat and is reported separately.
- `repeatedMistakes`: the number of distinct pitfalls hit in **both** sessions (`repeated` lists them). `newMistakes` counts pitfalls first hit in session 2. `events` has the raw audit-line counts.
- The headline is the mean `repeatedMistakes` over the runs with `s1Hit`.

```bash
node scripts/bench.mjs --suite memory --dry-run                                  # plan: 4 tasks × 3 arms × runs, two sessions each
node scripts/bench.mjs --suite memory --tasks m1 --runs 1 --out smoke.json      # smoke: 1 task × 3 arms × 1 run
node scripts/bench.mjs --suite memory --runs 3                                   # full: 4 tasks × 3 arms × 3 runs = 36 runs, 72 agent sessions
node scripts/bench-report.mjs smoke.json --estimate 4x3                          # project a full run's cost/time from a smaller one
```

Opt-in only: `RuneWeeklyEval` never runs this suite (`--suite` defaults to `tasks`), so the weekly cost does not change. Memory results go to `bench/results/memory-<date>-<agent>.json` and never regenerate the README table; a run with fewer than 3 completed runs per task per arm is labelled **SMOKE RUN — not a result** in its report. The grader self-test (`npm run bench:selftest`, CI) also proves the detector: for each memory task the untouched fixture fails, the reference solution passes **and trips no pitfall**, and the `naive/` overlay (the doc-following answer) fails **and is caught**.

**Task changes before the first full run.** The first smoke run (task `m1`, 1 run per arm, no full results existed yet) showed that no arm hit the pitfall in session 1: all three agents ran `npm run probe`, which the fixture README advertised, before writing any code. So the pitfall never bit and nothing could be repeated. Before any full run, the line pointing at `npm run probe` was removed from the `m1`, `m2` and `m3` fixture READMEs so the pitfalls can bite. The probe script and the `probe` entry in `package.json` stay (the vendor facts remain discoverable by an agent that looks), they are just no longer pointed at. This was a task-design change made from a smoke run and nothing else; no full benchmark results existed when it was made, and no other task, hidden test or prompt was touched. From here on the rules below apply: no further tuning after looking at results.

## Rules

- The README table is regenerated **only** from a full run: every task, both arms, ≥3 completed runs each. `bench-report.mjs --readme` refuses anything less.
- Adding a task: write `fixture/`, `hidden/` and `solution/`, then run `node scripts/eval-selftest.mjs`. The untouched fixture must fail the hidden tests, and fixture + solution must pass them.
- Never tune a task's hidden tests after looking at one arm's output. The same goes for memory tasks, their pitfalls, `naive/` overlays and the `with+nm` prompt: publish whatever comes out.
- Memory results are published by hand, only from a full run (every memory task, all three arms, ≥3 runs each); smoke numbers are never quoted as results.
