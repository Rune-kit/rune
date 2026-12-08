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

Options for `bench.mjs`: `--agent grok|claude|codex`, `--model`, `--runs`, `--tasks`, `--arms without,with`, `--max-turns` (60), `--timeout-min` (20), `--rune-dir` (the Rune checkout under test, default this repo), `--keep` (keep the temp dirs), `--out`.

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

## Rules

- The README table is regenerated **only** from a full run: every task, both arms, ≥3 completed runs each. `bench-report.mjs --readme` refuses anything less.
- Adding a task: write `fixture/`, `hidden/` and `solution/`, then run `node scripts/eval-selftest.mjs`. The untouched fixture must fail the hidden tests, and fixture + solution must pass them.
- Never tune a task's hidden tests after looking at one arm's output.
