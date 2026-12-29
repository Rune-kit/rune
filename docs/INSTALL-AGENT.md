# Install Rune — Agent Runbook

This runbook is written for an AI agent whose user gave it the Rune repository URL (`https://github.com/rune-kit/rune`) and said **"install this for me"**. Follow the steps in order. Steps marked **[AUTONOMOUS]** you execute directly; steps marked **[ASK USER]** require a user decision, secret, login, or payment.

> **Prerequisite:** Node.js **20+** (`node -v`).

---

## 1. Detect OS and Installed Agent Platforms [AUTONOMOUS]

Inspect the host OS and which AI coding agents are installed before choosing install flags:

```bash
# macOS / Linux
uname -s && node -v
for bin in claude grok codex cursor opencode gemini aider; do
  command -v "$bin" >/dev/null 2>&1 && echo "found: $bin"
done
```

```powershell
# Windows (PowerShell)
$PSVersionTable.OS; node -v
foreach ($bin in 'claude','grok','codex','cursor','opencode','gemini','aider') {
  if (Get-Command $bin -ErrorAction SilentlyContinue) { Write-Host "found: $bin" }
}
```

**Verify:** Node.js is `v20.x` or higher, and you know the target platform(s): `claude`, `grok`, `codex`, `cursor`, `opencode`, `gemini`, or `antigravity`.

---

## 2. Install the Rune CLI [AUTONOMOUS]

Install globally so `rune` (and `rune serve` services / Windows logon tasks) point to a permanent path instead of a temporary `npx` cache:

```bash
npm i -g @rune-kit/rune
```

**Verify:**

```bash
rune --version
```

---

## 3. Configure Rune for the Detected Platform [AUTONOMOUS]

- **Interactive / auto-detect (recommended):**
  ```bash
  rune setup
  ```
  Or non-interactively in a project directory (`--here`) or globally (`--global`):
  ```bash
  rune setup --here --preset gentle
  ```
- **Platform-specific native installs or compile:**
  - **Claude Code:** `/plugin marketplace add rune-kit/rune` then `/plugin install rune@rune-kit` (or `rune init --platform claude && rune build`)
  - **Grok Build / CLI:** `grok plugin install rune-kit/rune --trust` (or `rune init --platform grok && rune build`)
  - **OpenAI Codex:** `rune init --platform codex && rune build`
  - **Cursor:** `rune init --platform cursor && rune build`
  - **OpenCode:** `rune init --platform opencode && rune build`
  - **Gemini CLI / Antigravity:** `gemini extensions install https://github.com/rune-kit/rune` or `rune init --platform antigravity && rune build`

**Verify:**

```bash
rune doctor --json
```

Confirm `doctor` exits `0` (no errors).

---

## 4. Optional Pro & Business Tiers [ASK USER]

Rune Free (MIT) includes all 67 core skills and 14 domain packs. If the user owns **Rune Pro** or **Rune Business** (private repos cloned locally), ask where those clones live or check `RUNE_PRO_ROOT` / `RUNE_BUSINESS_ROOT`.

```bash
# Pass explicitly to setup or serve:
rune setup --tier pro,business
# Or set environment variables:
#   RUNE_PRO_ROOT=/path/to/rune-pro
#   RUNE_BUSINESS_ROOT=/path/to/rune-business
```

**Verify:**

```bash
rune status
```

Confirm detected Pro/Business pack counts appear alongside Free.

---

## 5. Install Runtime Discipline Hooks [AUTONOMOUS, ask if user wants `strict`]

Default to `--preset gentle` (warns without blocking). Ask the user before enabling `--preset strict`.

```bash
rune hooks install --preset gentle --platform all
```

Replace `all` with a specific platform (`claude`, `codex`, `cursor`, `windsurf`, `antigravity`, `grok`, `gemini`, `opencode`) or add `--global` if installing user-wide.

**Verify:**

```bash
rune hooks status --platform all
rune doctor --hooks
```

---

## 6. Host Skills Over MCP with `rune serve` [ASK USER for exposure mode & secrets]

`rune serve` exposes Free + Pro + Business skills over Streamable HTTP MCP (with the **MCP Skills extension** for Claude Code and OpenCode, plus standard MCP tools for Grok Bot and other clients).

### Choose an exposure mode

| Mode | Command | Needs user? |
|---|---|---|
| **Local only** (same machine) | `rune serve setup --yes --expose local` | No |
| **Quick tunnel** (public HTTPS, URL changes on restart) | `rune serve setup --yes --expose tunnel` | No (downloads `cloudflared` to `~/.rune/bin`) |
| **Named tunnel (fixed domain on Cloudflare)** | `rune serve setup --yes --expose tunnel --hostname rune.example.com` | **Yes** — `CLOUDFLARE_API_TOKEN` (remote-managed) or browser `cloudflared tunnel login` (local fallback) |
| **Own domain (Caddy / nginx)** | `rune serve setup --yes --expose domain --domain rune.example.com` | **Yes** — DNS + reverse proxy |
| **Tailscale Funnel** | `rune serve setup --yes --expose tailscale` | **Yes** — Tailscale Funnel enabled on node |

### Keep it running across reboots
- **Windows:** add `--autostart` to register a hidden per-user logon Scheduled Task (`--no-autostart` removes it).
- **Linux (systemd user session):** add `--service` (and run `sudo loginctl enable-linger "$USER"` if prompted).

> **Security rule (NEVER break):** In non-TTY/agent shells, `rune serve setup --yes` writes a new bearer key to `~/.rune/serve.key` (`0600`) and a Cloudflare tunnel token to `~/.rune/serve-tunnel.token` (`0600`). **Never print, echo, or paste keys or tokens into chat.** Tell the user the file path so they can store it in their password manager.

### Connect clients
- **Show copy-paste steps for any client:**
  ```bash
  rune serve connect all
  ```
- **Auto-wire JSON hosts (OpenCode, Cursor):**
  ```bash
  rune serve connect opencode --write --global
  rune serve connect cursor --write
  ```
  (`--print-config` prints the JSON snippet without writing.)
- **Claude Code & OpenCode (MCP Skills extension):** automatically advertised by `rune serve` over MCP SDK v2 — once connected via `rune serve connect claude` or `rune serve connect opencode --write --global`, the host lists Rune skills natively.
- **Grok Bot:** requires a public HTTPS URL (`--expose tunnel` or `--expose tunnel --hostname <host>`). Run `rune serve connect grok-bot` and have the **[ASK USER]** confirm the custom MCP connector card with the bearer key from `~/.rune/serve.key`.

**Verify:**

```bash
rune serve status
rune serve doctor
```

With `RUNE_KEY` set in the environment, `rune serve doctor` verifies both local and public endpoints, auth enforcement (`401` without key), and a full MCP `initialize` + `tools/list` handshake.

---

## 7. Business Console, Updates & Ongoing Health [AUTONOMOUS]

- **Business Console** (when Business tier is installed):
  - Standalone: `rune console --project .` (or `rune console --demo` to preview sample data)
  - Mounted on `rune serve`: start with `rune serve --console --console-project .`
- **Update Rune and tier repos:**
  ```bash
  rune update
  ```
  Pulls detected Pro/Business repos, checks npm for newer `@rune-kit/rune`, rewrites managed platform files, and runs `rune doctor`.
- **Health check any time:**
  ```bash
  rune doctor
  ```

---

## What to Ask the User vs. Decide Yourself

| Decide yourself **[AUTONOMOUS]** | Ask the user **[ASK USER]** |
|---|---|
| Detect OS, Node version, installed agent CLIs | Whether to buy or point to private Pro / Business repos |
| Run `npm i -g @rune-kit/rune`, `rune init`, `rune build` | Exposure mode for `rune serve` (local vs quick tunnel vs fixed domain) |
| Install `--preset gentle` hooks | Upgrading hooks to `--preset strict` |
| Run `rune doctor`, `rune status`, `rune serve status` | Cloudflare API token / browser `cloudflared tunnel login` |
| Wire local `opencode` / `cursor` MCP config (`--write`) | Handling `~/.rune/serve.key` and confirming Grok Bot connectors |

---

## Feature Discovery — When to Offer Hidden Features

Proactively mention these when they fit the user's situation:

| Feature | Command | When to offer it |
|---|---|---|
| **Fixed-URL Cloudflare Tunnel** | `rune serve setup --expose tunnel --hostname <host>` | User has a Cloudflare domain and is tired of quick-tunnel URLs changing on restart. |
| **Hidden Windows Autostart** | `rune serve setup --autostart` | User runs `rune serve` on Windows and wants it to survive reboots with no console window. |
| **MCP Skills Extension** | `rune serve` + `rune serve connect claude` / `opencode` | User wants one machine's Free + Pro + Business skills available natively in Claude Code or OpenCode. |
| **Runtime Discipline Hooks** | `rune hooks install --preset gentle` | User wants automatic preflight, secret hygiene, sentinel, and completion gates on every turn. |
| **Mechanical Verification** | `rune verify --checks --integrity --junk` | User wants cached typecheck/lint/test gates plus test-weakening and junk-assertion checks before commit. |
| **Comprehension Dashboard** | `rune dashboard` | User wants a visual verdict and 30-day gate/governance summary for their project. |
| **Interactive Mesh Graph** | `rune visualize` | User wants to explore how Rune's 5-layer skills and signals connect in the browser. |
| **Capability Model Routing** | `rune route --requires <caps> --json` | User wants to route a task to the cheapest capable model role automatically. |
| **Business Console** | `rune console` / `rune serve --console` | User has Rune Business and wants a live dashboard for deadlines, contracts, compliance, and rules. |
| **One-Command Sync & Upgrade** | `rune update` | User wants to pull Pro/Business repos, check for new Free releases, and re-verify in one step. |
| **Machine-Readable Diagnostics** | `rune doctor --json` | An agent or CI pipeline needs structured health checks with fix hints. |
| **Cross-Session Neural Memory** | See `docs/NEURAL-MEMORY.md` | User wants persistent associative memory across sessions via `nmem-mcp`. |
