# OpenCode

Rune treats OpenCode as a first-class runtime: it compiles the whole skill mesh
plus the native surfaces OpenCode 2 exposes. Nothing is a settings-file hack —
agents, commands and hooks are all discovered from `.opencode/`.

## What gets written

| Path | Surface |
|------|---------|
| `.opencode/skills/rune-<name>/SKILL.md` | 67 core skills + 14 packs |
| `.opencode/agents/rune-<name>.md` | 66 subagents (`mode: subagent`) |
| `.opencode/commands/rune.md` | `/rune <action> <task>` router |
| `.opencode/plugins/rune/index.ts` | lifecycle hooks (`Plugin.define`) |
| `.opencode/opencode.json` | Rune-owned MCP server + permission allows |
| `AGENTS.md` | managed `<!-- rune:opencode:start -->` block |

```bash
npx @rune-kit/rune init --platform opencode
```

Or wire everything including tier skills and hooks in one step:

```bash
npx @rune-kit/rune setup --platform opencode --preset gentle
```

## Subagents

Each `agents/<name>.md` becomes `.opencode/agents/rune-<name>.md` with
`mode: subagent`, the same description, and the body as the system prompt. The
Claude `tools:` list becomes OpenCode `permissions`:

| Source tools | OpenCode denies |
|--------------|-----------------|
| no `Edit`/`Write`/`Patch` | `edit` |
| no `Bash` | `shell` |
| no `WebFetch` | `webfetch` |
| no `WebSearch` | `websearch` |

Read-only agents such as `rune-reviewer`, `rune-sentinel` and `rune-scout`
therefore cannot mutate files or run shell commands, while `rune-coder` keeps
both.

Launch one from the subagent tool, or headless:

```bash
opencode run "review the current diff" --agent rune-reviewer --format json
```

## Slash command

`.opencode/commands/rune.md` is the `/rune` router. `$ARGUMENTS` receives the
action and task:

```text
/rune cook add rate limiting to the login endpoint
/rune sentinel
```

## Hooks

OpenCode 2 hooks are a runtime plugin, not a JSON list. Rune generates
`.opencode/plugins/rune/index.ts`:

```ts
export default Plugin.define({
  id: "rune",
  async setup(ctx) {
    await ctx.tool.hook("execute.before", ...)  // preflight + sentinel
    await ctx.tool.hook("execute.after", ...)   // dependency-doctor + quarantine
    // session.idle → completion-gate
  },
})
```

Every hook shells out to `rune hook-dispatch <skill> --format opencode`, so the
same gates run here as in Claude Code, Codex, Cursor and Gemini. The default
`gentle` preset warns; `--preset strict` throws and blocks the tool call.

```bash
npx @rune-kit/rune hooks install --platform opencode --preset strict
npx @rune-kit/rune hooks status  --platform opencode
npx @rune-kit/rune hooks uninstall --platform opencode
```

Local plugins load automatically. Restart OpenCode (or `opencode reload`) after
install because plugin setup runs at startup.

Testing a local Rune checkout instead of the published package? Point the
plugin at it (both must be in the environment OpenCode's **server** starts
from, which is why `opencode service set env` exists):

```bash
opencode service set env RUNE_BIN  /path/to/rune/compiler/bin/rune.js
opencode service set env RUNE_NODE /path/to/node   # optional; defaults to "node"
```

Inside OpenCode `process.execPath` is the OpenCode binary, so the plugin never
reuses it as a Node interpreter.


## MCP

`.opencode/opencode.json` gets one Rune-owned entry:

```jsonc
{
  "mcp": {
    "servers": {
      "rune": {
        "type": "remote",
        "url": "http://127.0.0.1:8787/mcp",
        "oauth": false,
        "headers": { "Authorization": "Bearer {env:RUNE_KEY}" }
      }
    }
  }
}
```

Start the server with `rune serve`, then `opencode mcp list` should show
`rune ✓ connected`. The key stays in `RUNE_KEY`; the file only holds
`{env:RUNE_KEY}`.

`rune serve connect opencode` prints the same snippet for a different host,
port or tunnel URL.

## Config safety

OpenCode merges `.opencode/opencode.json` with every other config file, so Rune
only owns its own keys:

- `mcp.servers.rune`
- `permissions` entries whose resource starts with `rune-`
- the `AGENTS.md` block

Your `mcp.servers.companion-agent`, permissions, instructions and the rest of
`AGENTS.md` are preserved. Re-running is byte-identical, and
`rune hooks uninstall --platform opencode` removes only Rune's entries.

## OpenCode 1

`opencode --version` (or `RUNE_OPENCODE_VERSION=1`) selects the v1 shapes:
`.opencode/plugin/rune.js` with the v1 async plugin API, a flat `mcp.rune`
entry, and legacy `permission` maps in agent frontmatter. Agents, commands and
skills keep the plural directories because both majors discover them.

## Verify

```bash
opencode debug agents     # 66 rune-* agents
opencode debug config     # .opencode/opencode.json discovered
opencode mcp list         # rune entry (connected once `rune serve` runs)
```
