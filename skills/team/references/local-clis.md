# Local CLIs

Rune subagents stay the default. This file is the handoff for a CLI already installed on the machine.

## Discover

Look for executables on PATH. A name in a document is not an install. Record a command only when it runs and prints a version or a help line. If none run, say so and keep the work on Rune subagents.

Do not install a CLI in order to hand the task off.

## Card

Show one card and stop. One row per command that actually ran:

| CLI | Check | Strength for this task | Branch |
|-----|-------|------------------------|--------|
| name | the version or help line | one line | `cli/<task>` |

The branch column is the branch the worktree would use. Do not create the worktree while showing the card.

## Yes

A yes names the CLI and the task. Silence is not a yes. A yes for a different question is not this yes. A yes for one task does not yes the next. Ask again before the next handoff.

## Start

After that yes, create a worktree on the named branch, then start the CLI there. The current working tree stays untouched. Two external CLIs do not share one working tree.

Lite mode still skips worktrees for Rune subagents. An external CLI is not that path. The cap of 3 parallel Task calls still applies to Rune subagents.

## Not this handoff

A Rune subagent, a cook stream, and a lite-mode pair are not an external CLI. Dispatch those in Phase 2. Do not show this card for them.
