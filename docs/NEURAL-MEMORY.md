# Neural Memory with Rune

Rune decides **how** your agent works. [Neural Memory](https://neuralmemory.theio.vn/) (NM) is what that work
**remembers next session**. NM is a separate, open-source (MIT) MCP server; Rune never requires it, and everything
here is optional.

## What it adds

Rune already keeps project state in files: `.rune/` (plans, decisions, progress) via `session-bridge` and `journal`.
That survives sessions, but it is per project and you have to read it.

NM adds a **semantic, cross-session, cross-project graph**: decisions, root causes and conventions are stored as a
graph of neurons and synapses and recalled by spreading activation. No vector database, no embedding API, one SQLite
file on your machine. Rune's `neural-memory` skill wires the two together:

| When | What the skill does |
|---|---|
| Session start / `cook` phase 0 | **Recall** — loads what is already known about the project before any work |
| After `cook`, `fix`, `debug`, `review`, `rescue` | **Capture** — saves decisions, root causes and pitfalls |
| Before compaction | **Flush** — saves what is still only in context |

Typical win: you hit a non-obvious pitfall on Monday (a vendor limit that the docs get wrong, a generated file that
`npm test` overwrites). On Friday a fresh session recalls it instead of rediscovering it.

## Install

```bash
pip install neural-memory        # Python 3.11+, Windows / Linux / macOS
nmem init --full                 # config + brain + MCP entry for Claude Code / Cursor + hooks
nmem doctor                      # checks the install; `nmem doctor --fix` repairs common problems
```

No Python? `uvx --from neural-memory nmem-mcp` or `npx neural-memory-mcp` run the same server.

## Wire the `nmem-mcp` MCP server

The server is a stdio command named `nmem-mcp`. **Register it as `neural-memory`**: Rune's skill calls the tools as
`mcp__neural-memory__nmem_*`, so that name has to match.

| Client | Command |
|---|---|
| Claude Code | `claude mcp add neural-memory -- nmem-mcp` |
| Grok CLI | `grok mcp add neural-memory nmem-mcp` |
| Any client with an `mcpServers` JSON file (Cursor, Windsurf, Gemini CLI, …) | see below |

```json
{ "mcpServers": { "neural-memory": { "command": "nmem-mcp" } } }
```

Restart the client, then ask it to run `/rune brain-health` or call `nmem_recall`. Notes:

- A fresh install exposes the 10-tool **standard** tier (`nmem_remember`, `nmem_recall`, `nmem_recap`, …). That covers
  recall and capture. Rune's hypothesis/evidence modes use extra tools: run `nmem config tier full` to expose all 63.
- Start recall queries with the project name (`"<project> auth session handling"`) so projects don't bleed together.
  The skill does this for you.
- `rune serve` users: NM is a separate server, add it next to Rune's in the client config.
- Try it without touching your real brain: `NEURALMEMORY_DIR=/tmp/scratch-brain nmem-mcp` keeps everything in that
  directory. The benchmark below does exactly this, one fresh directory per run.

## Does it help? Benchmark

`bench/memory/` measures it. Each task is **two sessions** in one repo with a fresh agent context each time: session 1
runs into a project-specific pitfall, session 2 has to finish the job without repeating it. Three arms — `without`,
`with` (Rune), `with+nm` (Rune + a fresh isolated NM brain per run) — graded by hidden tests on the final state, plus
tokens, time and a mechanical **repeated-mistake** count. How it works and how to run it: [`bench/README.md`](../bench/README.md).

```bash
node scripts/bench.mjs --suite memory --dry-run               # the plan, no model
node scripts/bench.mjs --suite memory --tasks m1 --runs 1     # smoke run (3 arms)
```

No results are published yet: only a full run (every memory task, all three arms, 3 or more runs each) will be.

## Links

- Neural Memory: <https://neuralmemory.theio.vn/> · `pip install neural-memory`
- Rune skill: [`skills/neural-memory/SKILL.md`](../skills/neural-memory/SKILL.md)
- File-based state (no NM needed): `session-bridge`, `journal`
