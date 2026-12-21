# Rune CLI

The Rune CLI compiles 67 AI coding skills into 16 platform-native formats. One skill mesh, every editor.

---

## Quick Start

**Step 1** -- Install and initialize in your project:

```bash
cd your-project
npx @rune-kit/rune init
```

Rune auto-detects your platform (Cursor, Windsurf, Antigravity) and compiles skills into the correct format.

**Step 2** -- Start your AI assistant:

```bash
# Cursor / Windsurf / Antigravity / Generic
# Open your editor -- skills are loaded automatically from the rules directory.

# Claude Code -- no compilation needed, Rune runs as a native plugin:
claude
```

**Step 3** -- Verify the setup:

```bash
npx @rune-kit/rune doctor
```

That's it. 67 skills are now active in your AI assistant.

> **Pro Tip**: For Claude Code, skip the CLI entirely. Install Rune as a plugin:
> `/plugin marketplace add rune-kit/rune` then `/plugin install rune@rune-kit` (inside Claude Code) -- skills load natively with zero compilation.

---

## Commands

### `rune init`

Interactive setup. Detects your platform, creates `rune.config.json`, and compiles all skills in one step.

```bash
npx @rune-kit/rune init
```

```
  +----------------------------------------------+
  |  Rune -- Less skills. Deeper connections.      |
  +----------------------------------------------+

  -> Detected: cursor
  -> Created rune.config.json
  -> Built 67 skills + 14 extensions to .cursor/skills/
```

**Flags**:

| Flag | Description | Example |
|------|-------------|---------|
| `--platform <name>` | Override auto-detection | `rune init --platform windsurf` |
| `--extensions <list>` | Enable specific extension packs | `rune init --extensions @rune/ui,@rune/backend` |
| `--disable <skills>` | Disable specific skills | `rune init --disable video-creator,asset-creator` |

If Claude Code is detected (`.claude-plugin/` exists), init exits early with a message -- no compilation needed.

---

### `rune build`

Recompile skills using existing config. Run after updating Rune or changing `rune.config.json`.

```bash
npx @rune-kit/rune build
```

```
  [parse]     Discovering skills...
  [transform] Platform: cursor
  [transform] Resolved 142 cross-references
  [transform] Resolved 87 tool-name references
  [emit]      67 skills + 14 extensions

  -> Built 67 files to .cursor/skills/
```

**Flags**:

| Flag | Description | Example |
|------|-------------|---------|
| `--platform <name>` | Override config platform | `rune build --platform windsurf` |
| `--output <dir>` | Override output directory | `rune build --output ../other-project` |
| `--disable <skills>` | Disable specific skills | `rune build --disable trend-scout` |
| `--manifest <path>` | Write the build manifest somewhere other than `<output>/rune-manifest.json` | `rune build --manifest ci/rune-manifest.json` |
| `--no-manifest` | Skip the manifest for this run | `rune build --no-manifest` |
| `--reproduce <manifest>` | Rebuild in a temp dir and compare hashes (never touches your output) | `rune build --reproduce rune-manifest.json` |

Every build writes `rune-manifest.json` by default: the Rune version, Node/OS, platform, tier versions, the config snapshot and a `sha256:` hash for each emitted file. It contains no timestamp and no absolute path, so it is safe to commit. Two builds of the same source and Rune version produce the same bytes — `rune build --reproduce` proves it.

> **Pro Tip**: Use `--output` to compile Rune into multiple projects from a single source.

---

### `rune doctor`

Validate compiled output. Checks that all skill files exist, cross-references resolve, and config is valid.

```bash
npx @rune-kit/rune doctor
```

Exits with code 0 if healthy, code 1 if issues found. Useful in CI pipelines.

**Flags**:

| Flag | Description |
|------|-------------|
| `--platform <name>` | Override config platform |
| `--against <manifest>` | Hash the compiled output and diff it against a build manifest (fails on drift) |
| `--strict` | Fail on warnings (for CI) |
| `--json` | Print one JSON document (checks with a `fix` hint, warnings, errors, mesh; `--against` is embedded as `against`; `--hooks` as `{healthy, hooks}`) |
| `--mesh` | Run the mesh integrity check only |
| `--hooks` | Run the hook drift report only |

`--against` answers "did anything change since this manifest was written?" without rebuilding: it flags edited, missing and unexpected files, and a different config snapshot or tier version. Use `rune build --reproduce` when you want to prove the compiler itself still emits the same bytes.

---

### `rune config`

Inspect the effective configuration and where each value came from. Values resolve in one order: **defaults → `rune.config.json` → `RUNE_*` env vars → CLI flags**.

```bash
rune config                 # same as `rune config explain`
rune config explain         # table: every key, effective value, source
rune config explain platform  # one key
rune config get platform    # value only (scriptable)
rune config path            # which file is in use
rune config check           # unknown keys + version problems; exit 1 on problems
rune config migrate         # show what an upgrade would change
rune config migrate --write # apply it
```

`config check` catches typos the compiler would otherwise ignore, and suggests the intended key:

```
  ⚠ unknown config key "platfrom" — did you mean "platform"? (ignored)
```

Environment overrides (useful in CI): `RUNE_PLATFORM`, `RUNE_DISABLE_SKILLS`, `RUNE_EXTENSIONS`, `RUNE_OUTPUT_INDEX`. Lists are comma-separated; `none` means empty and `all` means every pack.

---

### `rune update`

Update an existing install in one command. Mirrors the manual "Updating" flow from the README:

1. **Pull paid tier repos** -- any detected Pro/Business checkout gets `git pull --ff-only`. Detection matches `rune setup`: `$RUNE_PRO_ROOT` / `$RUNE_BUSINESS_ROOT` env vars first, then sibling dirs (`../Pro`, `../Business`). Absent tiers and non-git checkouts are skipped with a note; a **failed** pull (dirty tree, auth, diverged branch) aborts the update with a non-zero exit -- nothing is silently half-updated.
2. **Re-run the managed setup rewrite in place** -- non-interactive. The installed platforms, preset, and tiers are detected from your project's existing hook config, so there are no prompts and nothing you didn't install gets added.
3. **Verify** -- compiled-output doctor (build-pipeline projects) + hook drift report, then a short summary of what was updated.

```bash
npx @rune-kit/rune@latest update
```

```
  Rune Update
  ────────────
  Tier repos:
    ✓ pro — pulled: Already up to date.
    · business — not detected — skipping
  Setup rewrite:
    Platforms: claude | Preset: gentle | Tiers: Free + pro
  Verify:
    Doctor: skipped — no rune.config.json — compiled-output check skipped
    Hook drift: 0 drifted, 0 missing, 0 error(s)
```

**Flags**:

| Flag | Description | Example |
|------|-------------|---------|
| `--no-pull` | Skip the tier `git pull` step | `rune update --no-pull` |
| `--preset <p>` | Override the detected preset | `rune update --preset strict` |
| `--tier <list>` | Override the detected tier list | `rune update --tier pro,business` |
| `--dry` | Preview -- no pulls, no writes | `rune update --dry` |

On Codex, if `.codex/hooks.json` changed, the summary reminds you to open `/hooks` and re-trust the definitions.

---

### `rune whats-new`

Highlights of the installed release and a link to the [changelog](https://rune-kit.github.io/rune/changelog.html):

```bash
rune whats-new          # human-readable
rune whats-new --json   # { version, date, summary, highlights[], url }
```

After an upgrade, the first interactive command (`rune update`, `setup`, `status`, `doctor`, …) prints the same once. It stays quiet on a non-TTY, with `--json`, in CI, and for `hook-dispatch` / `serve` / `verify`. Turn it off with `RUNE_NO_WHATS_NEW=1`.

### `rune serve`

Host this machine's Rune skills (Free + any Pro/Business tier it has) as an MCP server, so agents on other machines use them without installing Rune.

```bash
rune serve                          # Streamable HTTP at http://127.0.0.1:8787/mcp, bearer key printed once
rune serve setup                    # key, HTTPS, service, health check, connect steps
rune serve connect opencode         # also: grok-bot claude grok codex cursor gemini antigravity | all
rune serve --host 0.0.0.0 --port 8787 --trust-proxy
rune serve --stdio                  # stdin/stdout (local, or `ssh my-vps rune serve --stdio`)
rune serve key rotate               # new key; the running server picks it up
```

`rune serve connect opencode` prints the MCP block for the OpenCode major on that machine (`mcp.servers.rune` on 2, flat `mcp.rune` on 1). Setup, HTTPS, per-agent connection and limits: [`docs/SERVE.md`](../SERVE.md). Agent runbook: [`docs/VPS-SETUP.md`](../VPS-SETUP.md).

### `rune help`

Show available commands and flags.

```bash
npx @rune-kit/rune help
```

---

## Platforms

Rune compiles to 16 platforms. Each gets skills in its native format.

| Platform | Output Directory | File Format | Detection Marker |
|----------|-----------------|-------------|------------------|
| Claude Code | _(native plugin)_ | `.md` (SKILL.md) | `.claude-plugin/` |
| Cursor | `.cursor/skills/` | SKILL.md (dir-per-skill) | `.cursor/` |
| Windsurf | `.windsurf/skills/` | SKILL.md (dir-per-skill) | `.windsurf/` |
| Antigravity | `.agents/skills/` | SKILL.md (dir-per-skill) | `.agents/` |
| Codex | `.agents/skills/` | SKILL.md + managed `AGENTS.md` + `.codex/agents/*.toml` + `.codex/hooks.json` | `.codex/` |
| OpenCode | `.opencode/skills/` + `.opencode/agents/` + `.opencode/commands/rune.md` + `.opencode/plugins/rune/` + `.opencode/opencode.json` + managed `AGENTS.md` | SKILL.md, subagents, `/rune`, hooks plugin, MCP config (v1 or v2) | `.opencode/` |
| Generic | `.ai/rules/` | `.md` | _(fallback)_ |
| OpenClaw | `.openclaw/rune/` | `.md` + manifest + TS entry | `.openclaw/` |
| Aider | `aider/rules/` | `.md` + `.aider.conf.yml` (read array) | `.aider.conf.yml` |
| GitHub Copilot | `.github/skills/` | SKILL.md (dir-per-skill) + `.github/copilot-instructions.md` | `.github/copilot-instructions.md` |
| Gemini CLI | `.gemini/skills/` | SKILL.md (dir-per-skill) + slim `GEMINI.md` | `GEMINI.md` |
| Qoder | `.qoder/skills/` | SKILL.md (dir-per-skill) + `AGENTS.md` | `.qoder/` |
| Qwen Coder | `.qwen/skills/` | SKILL.md (dir-per-skill) + slim `QWEN.md` | `QWEN.md` |
| Grok Build | `.grok/skills/` | SKILL.md (dir-per-skill) | `.grok/` |
| Cline | `.cline/skills/` | SKILL.md (dir-per-skill) | `.cline/` |
| Any Agent Skills runtime (`agents`) | `.agents/skills/` | SKILL.md (dir-per-skill), skills only | _(explicit `--platform agents`)_ |

### Claude Code

Rune is a native Claude Code plugin. No compilation needed.

```bash
# Install as plugin (recommended) — inside Claude Code
/plugin marketplace add rune-kit/rune
/plugin install rune@rune-kit

# Or use Rune as a local plugin during development
claude --plugin-dir /path/to/rune
```

Skills load directly from `skills/*/SKILL.md`. The CLI detects `.claude-plugin/` and skips compilation:

```
  -> Claude Code detected -- Rune works as a native plugin. No compilation needed.
```

### Cursor

Skills compile to `.cursor/skills/rune-<name>/SKILL.md` (Cursor 2.4+ Agent Skills — loaded on demand).

```bash
npx @rune-kit/rune init --platform cursor
```

Output: `.cursor/skills/rune-cook/SKILL.md`, `.cursor/skills/rune-plan/SKILL.md`, etc.

Each SKILL.md gets standard Agent Skills frontmatter (`name` + `description`). Cross-references between skills are rewritten to `rune-<skill-name>` format.

### Windsurf

Skills compile to `.windsurf/skills/rune-<name>/SKILL.md` (Cascade Skills).

```bash
npx @rune-kit/rune init --platform windsurf
```

Output: `.windsurf/skills/rune-cook/SKILL.md`, `.windsurf/skills/rune-plan/SKILL.md`, etc.

### Antigravity

Skills compile to `.agents/skills/rune-<name>/SKILL.md` (Google Antigravity Agent Skills).

```bash
npx @rune-kit/rune init --platform antigravity
```

Output: `.agents/skills/rune-cook/SKILL.md`, `.agents/skills/rune-plan/SKILL.md`, etc.

### OpenAI Codex

Install Rune as a native Codex plugin, then compile project-scoped roles and wire synchronous hooks:

```bash
codex plugin marketplace add rune-kit/rune
codex plugin add rune@rune-kit
npx @rune-kit/rune setup --here --platform codex
```

Inside Codex, open `/hooks` to review and trust the installed definitions. Project output includes `.agents/skills/`, a Rune-managed block in `AGENTS.md`, `.codex/agents/rune-{heavy,standard,fast}.toml`, and `.codex/hooks.json`.

If you only want source compilation without installing the plugin:

```bash
npx @rune-kit/rune init --platform codex
```

Codex's `[tui].status_line` supports built-in footer items only. The full rich Pro Pulse display runs as an external watcher/HUD, not as an arbitrary executable status-line hook.

### Generic

Fallback for any AI IDE that reads markdown rules from a directory.

```bash
npx @rune-kit/rune init --platform generic
```

Output: `.ai/rules/rune-cook.md`, `.ai/rules/rune-plan.md`, etc.

### OpenClaw

Skills compile to an OpenClaw plugin structure with manifest, TypeScript entry point, and skill files.

```bash
npx @rune-kit/rune init --platform openclaw
```

Output structure:

```
.openclaw/rune/
  openclaw.plugin.json       # Plugin manifest
  src/index.ts               # register(api) entry point
  skills/                    # Compiled skill files
    rune-cook.md
    rune-plan.md
    rune-skill-router.md
    ...
```

After building, add Rune to your OpenClaw config (`openclaw.json`):

```json
{
  "plugins": {
    "load": {
      "paths": ["./.openclaw/rune"]
    },
    "entries": {
      "rune": {
        "enabled": true
      }
    }
  }
}
```

The generated `src/index.ts` registers a `before_agent_start` hook that injects the skill-router instructions, so OpenClaw routes tasks through Rune skills automatically.

> **Pro Tip**: If you also use the NeuralMemory plugin, Rune coexists with it --
> NeuralMemory occupies the `memory` slot while Rune occupies `skills`.
> Setup for every other client: [`docs/NEURAL-MEMORY.md`](../NEURAL-MEMORY.md).

---

## Auto-Detection

When you run `rune init` without `--platform`, Rune checks for these markers in order:

| Priority | Marker | Platform |
|----------|--------|----------|
| 1 | `.claude-plugin/` | Claude Code (exits early) |
| 2 | `.cursor/` | Cursor |
| 3 | `.windsurf/` | Windsurf |
| 4 | `.agent/` | Antigravity |
| 5 | _(none found)_ | Prompts for selection |

If no marker is found, Rune shows the available platforms and asks you to choose. Unknown input defaults to `generic`.

---

## Configuration

`rune init` creates a `rune.config.json` in your project root:

```json
{
  "$schema": "https://rune-kit.github.io/rune/config-schema.json",
  "version": 1,
  "platform": "cursor",
  "source": "/path/to/rune",
  "skills": {
    "disabled": []
  },
  "extensions": {
    "enabled": null
  },
  "output": {
    "index": true,
    "manifest": true
  }
}
```

| Field | Type | Description |
|-------|------|-------------|
| `platform` | string | One of the 16 targets listed above |
| `source` | string | Path to Rune installation (auto-set by init) |
| `skills.disabled` | string[] | Skills to exclude from compilation |
| `extensions.enabled` | string[] or null | Extension packs to include (`null` = all) |
| `output.index` | boolean | Generate `skill-index.json` for auto-trigger hooks |
| `output.manifest` | boolean | Write `rune-manifest.json` after each build (default `true`) |
| `tiers.pro` | string | Optional path to the Pro `extensions/` directory |
| `tiers.business` | string | Optional path to the Business `extensions/` directory |

Edit this file directly, then run `rune build` to recompile. Run `rune config explain` to see which source won for each key — it also catches typo'd keys that would otherwise be silently ignored.

> **Pro Tip**: Commit `rune.config.json` to your repo so teammates get the same skill configuration.

---

## Extension Packs

Rune ships 14 free extension packs (L4 layer). Each adds domain-specific skills.

| Pack | Skills | Domain |
|------|--------|--------|
| `@rune/ui` | 10 | UI component patterns, design systems, accessibility, cinematic 3D hero |
| `@rune/backend` | 8 | API design, database patterns, auth, caching |
| `@rune/devops` | 9 | CI/CD, Docker, Kubernetes, edge/serverless |
| `@rune/mobile` | 9 | React Native, Flutter, deep linking, OTA |
| `@rune/security` | 7 | OWASP, pen testing, threat modeling, supply chain |
| `@rune/trading` | 7 | Backtesting, quant analysis, market data |
| `@rune/saas` | 6 | Multi-tenancy, billing, onboarding, feature flags |
| `@rune/ecommerce` | 7 | Cart, checkout, inventory, payments, tax |
| `@rune/ai-ml` | 10 | LLM architecture, prompt patterns, RAG, agents |
| `@rune/gamedev` | 13 | Game loops, ECS, physics, multiplayer, audio, cinematic scenes |
| `@rune/content` | 8 | CMS, SEO, i18n, MDX, video repurpose, trailer and product videos |
| `@rune/analytics` | 7 | SQL patterns, A/B testing, funnels, dashboards |
| `@rune/chrome-ext` | 6 | MV3 scaffold, messaging, storage, CWS publish |
| `@rune/zalo` | 7 | Zalo OA messaging, webhooks, rate limiting |

**Enable specific packs**:

```bash
npx @rune-kit/rune init --extensions @rune/ui,@rune/backend,@rune/trading
```

**Enable all packs** (default):

```bash
npx @rune-kit/rune init
# extensions.enabled = null means all packs are included
```

**Disable via config**:

```json
{
  "extensions": {
    "enabled": ["@rune/ui", "@rune/backend"]
  }
}
```

---

## Pro Tips

**CI Integration** -- Add Rune build to your CI pipeline to keep skills in sync:

```yaml
# .github/workflows/rune.yml
- name: Compile Rune skills
  run: npx @rune-kit/rune build
- name: Validate output
  run: npx @rune-kit/rune doctor
```

**Monorepo Setup** -- Compile to multiple packages from one Rune source:

```bash
npx @rune-kit/rune build --output packages/frontend --platform cursor
npx @rune-kit/rune build --output packages/backend --platform generic
```

**Selective Skills** -- Disable skills you don't need to reduce noise:

```bash
npx @rune-kit/rune init --disable video-creator,asset-creator,trend-scout
```

**Keep Updated** -- One command pulls tier repos, re-runs the managed rewrite, and verifies:

```bash
npx @rune-kit/rune@latest update
```

---

## Troubleshooting

**"No platform configured"** when running `rune build`:
- Run `rune init` first to create `rune.config.json`.

**"Unknown platform"** during init:
- Platform ids: `claude`, `codex`, `cursor`, `windsurf`, `antigravity`, `opencode`, `openclaw`, `generic`, `aider`, `copilot`, `gemini`, `qoder`, `qwen`, `grok`, `cline`, `agents`.
- Claude Code users don't need the CLI -- install as a plugin instead.

**Skills not loading in Cursor**:
- Verify files exist in `.cursor/skills/`.
- Check that each skill dir contains a `SKILL.md`.
- Restart Cursor to pick up new rule files.

**Skills not loading in Windsurf / Antigravity**:
- Windsurf reads `.windsurf/skills/`. Antigravity reads `.agents/skills/`.
- Check that your editor version supports Agent Skills.

**"No rune.config.json found"** when running `rune doctor`:
- Run `rune init` to generate the config file.

**Build errors on specific skills**:
- Check the error output for the skill name and issue.
- Use `--disable <skill>` to skip problematic skills temporarily.
- Report issues at https://github.com/rune-kit/rune/issues.
