# Changelog

All notable changes to Rune are documented here.
Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added
- **Cloudflare named tunnels for `rune serve` (`--expose tunnel --hostname <host>`).** Give `rune serve` a fixed public HTTPS hostname on any Cloudflare domain instead of a rotating quick-tunnel URL. With `CLOUDFLARE_API_TOKEN`, setup creates a remote-managed tunnel, configures ingress to `127.0.0.1:<port>`, creates a proxied CNAME, and stores the run token in a `0600` file (`~/.rune/serve-tunnel.token`, never printed or stored in `serve.json`). Without an API token, falls back to `cloudflared tunnel login` / `create` / `route dns` with a local `0600` YAML config. Works with `rune serve status`, `doctor`, `start`, and Windows `--autostart` (`windowsHide: true`).
- **Agent-facing install runbook (`docs/INSTALL-AGENT.md`).** Step-by-step runbook linked from `AGENTS.md`, `README.md`, `llms.txt`, `docs/llms-full.txt`, and the docs site so an AI agent given only the repo URL can install Rune completely (CLI, platform compile, hooks, `rune serve` with fixed tunnels and MCP Skills extension, Business Console, `rune update`, `rune doctor`, and a feature-discovery table), with clear `[AUTONOMOUS]` vs. `[ASK USER]` boundaries and CLI command verification tests.
- **`@rune/ui` v0.5.0 — Reference teardown workflow, premium motion pattern library, and motion-aware visual QA.** No new skill: `design-decision` gets `references/reference-teardown.md` and `teardown-probe.mjs` (Playwright probe capturing CSS variables, `document.getAnimations()` timings, and timestamped mid-flight frames into `.rune/reference-spec.md`); `animation-patterns` gets `references/premium-motion-patterns.md` (12 original Motion (`motion/react`), CSS, Radix `data-state`, GSAP+Flip, Anime.js v4, and Svelte 5 recipes plus distilled `magicui` effects and `echarts` motion/theming pointer — with OSS attributions for `motiondivision/motion`, `magicuidesign/magicui`, `radix-ui/primitives`, `pacocoursey/cmdk`, `juliangarnier/anime`, and `apache/echarts`: FLIP panel morphs, anchor-aware popovers & notifications, settings section transitions & circular theme reveals, drawers/sheets, frequency-gated command palettes, toast stacks, gliding `clip-path`/layoutId indicators, reading-order staggers, pointer-gated hover micro-interactions, spring presets, reduced-motion fallbacks, and compositor performance rules); `motion-audit.md` and `browser-pilot/references/ui-verification-loop.md` gain a 5-dimension / 10-point Motion Quality Scorecard and explicit "not done until it matches the spec" exit gates. Choosing (UI/UX Pro Max) vs. Crafting pointers wired across `design-decision`, `animation-patterns`, `component-patterns`, `skills/design`, and `extensions/ui/PACK.md`; no descriptions were lengthened.
- **Repeatable UI verification, motion audit and state-matrix snapshots, ported from anomalyco/rune (MIT).** No new skill: the patterns live in reference files of existing skills. `browser-pilot` gets `references/ui-verification-loop.md`: pinned conditions, a saved JSON scenario, a screenshot plus accessibility snapshot at each checkpoint, comparison across runs, and assertions on the accessibility tree by role and name. `@rune/ui` `animation-patterns` gets `references/motion-audit.md`: frame-by-frame recording of a scripted interaction, findings (pop-in/out, cut exit, jumps, overshoot, jiggle, never-settles, reduced-motion leak, pixel jitter), per-step `expect` hints, and an allowlist where every entry needs a reason. `@rune/ui` `component-patterns` gets `references/state-matrix.md`: captures across light/dark, desktop/mobile, motion/reduced motion and component states, plus a structural diff of the accessibility snapshot and an image diff with `similarity` and `off` scores. `@rune/content` `video-repurpose` → `ui-recording.md` gains clip extras: stop when idle, crop to one element, slow motion, and a sidecar JSON of marks. Short pointer lines were added to the bodies of `browser-pilot`, `verification`, `test` (test-types), `design` (MOTION-CRAFT §12), `animation-patterns` and `component-patterns`; no descriptions were lengthened.
- **Budget guard for fan-out.** `compiler/lib/budget-guard.js` reserves before a paid call, settles with the measured cost and refuses past the cap (`RUNE_BUDGET_USD`, default $5 per session). The money-only ledger lives in `.rune/cache/budget/`, mutations are locked and reloaded (no lost updates between fan-out processes), a corrupt ledger refuses new reservations until inspected, and stale reservations expire after 2 h. `council` and `team` require a reservation before dispatching paid work.
- **Evidence-bound test-change approvals.** The `Test-Change-Approved` / `RUNE_TEST_CHANGE_APPROVED` override must now carry the `[subject: <64 hex> epoch: <n>]` marker printed in the block message: the subject binds it to the exact diff and the epoch makes it revocable with `rune verify --revoke-approvals`. A bare reason no longer approves anything.

## [2.39.1] - 2026-12-21

### Fixed
- **OpenCode `AGENTS.md` keeps the real skill counts.** `rune hooks install` and `rune update` regenerated the managed block without build stats and wrote "0 core skills"; the counts are now derived from the source tree (67 core skills + 14 packs) and real build stats still override them.

## [2.39.0] - 2026-12-21

### Added
- **Loop guard in the hook runtime.** Repeating the same tool call with the same arguments warns after 3 consecutive calls and blocks after 5 under the strict preset (advisory in gentle). Shell calls are counted by sentinel, other tools by preflight; read-only tools reset the streak. State is one hash-only file per session under `.rune/cache/loop-guard/`, pruned after 24 h or 64 entries, and any error fails open. `cook`'s loop-detection reference documents it.
- **Secret hygiene for `.rune/` writes.** After a tool writes a file under `.rune/`, the dependency-doctor hook scans it (2 MB cap, binary-safe, symlink-escape safe) and reports rule ids and line numbers, never the value. `journal` and `session-bridge` now require redaction before persisting.
- **`rune serve connect --print-config` and `--write [--global]`.** For OpenCode and Cursor it prints only the JSON snippet or merges Rune's MCP entry into the host config: other keys and servers are preserved, the write is atomic (fsync + rename, mode kept, symlinks followed), and only env placeholders are written (`{env:RUNE_KEY}` in OpenCode, `${env:RUNE_KEY}` in Cursor), never the key. OpenCode 1 and 2 shapes are both supported.
- **`rune doctor --json`.** One machine-readable document per mode: the doctor document (checks with a `fix` hint where one is known, warnings, errors, plus the mesh; `--against` embedded), the mesh document with `--mesh`, and `{healthy, hooks}` with `--hooks`. Human output and exit codes are unchanged.

### Fixed
- **Oversized MCP request bodies no longer surface as ECONNRESET.** `rune serve` answered 413 with `Connection: close` while the body was still uploading, so the socket close could reset the connection before the client read the response (reproduced 16/200 on a loopback stress run). It now drains the body with a byte/time cap, keeps the connection alive, and delivers the 413 instead of resetting (0/400 after).

## [2.38.1] - 2026-12-21

### Fixed
- **`rune hooks install --global --platform <name>` targets that platform's user config.** It always wrote `~/.claude/settings.json` and ignored `--platform`, while `rune hooks uninstall --global` removed entries from the project's `.claude/settings.json` instead. Both now resolve the same target (`~/.claude/settings.json`, `~/.grok/hooks/`, …); Claude stays the default when no platform is given.

## [2.38.0] - 2026-12-21

### Added
- **`symbol-hits` PostToolUse hook.** After a Grep tool call or a Bash `grep`/`rg`, it appends the definition enclosing each hit line (`[symbols] … file:start-end symbol <- hit lines`) so the agent reads the right function instead of guessing a window. JS/TS/CJS/MJS only; ranges are recomputed from the file on disk (comments, strings and regex literals masked), and it abstains rather than guessing. Identity is the range plus the qualified name, so overloads of one name stay separate. Caps: 8 lines / 1 200 chars / 20 files / 50 hits / 1.5 s. `SYMBOL_HITS_DISABLE=1` silences it. Registered in the plugin `hooks/hooks.json`; preset wiring is pending.

## [2.37.0] - 2026-12-16

### Added
- **`rune verify --checks`** runs the project's own typecheck, lint and test commands, detected from `package.json` (npm/pnpm/yarn/bun), Python (ruff, mypy, pytest), Go (`go vet`, `go test`) and Rust (`cargo clippy`, `cargo test`), or set in `.rune/checks.json`. A tool that isn't installed is reported as SKIP, never as a pass. A test command that exits 0 after running zero tests is a FAIL. Results are cached per working-tree hash, computed through a throwaway git index (your index is never touched, `.rune/` is excluded). Exit 0 green, 2 red.
- **Critical zones (`.rune/critical.json`).** `rune onboard` now tags code where a wrong answer is expensive: `money`, `auth`, `crypto`, `concurrency`, `state-machine`, `parser` and `migration`. It uses path keywords plus specific API signals (`bcrypt`, `createCipheriv`, `worker_threads`, `ALTER TABLE`, …) and skips test files. The zones are written to `.rune/critical.json` and listed in `INVARIANTS.md`. Zones you add by hand with `"source": "manual"` survive re-runs. `plan` marks phases that touch a zone `critical: <tag>`, and `cook` and `test` then require a property-based test plus runtime invariant assertions there. When a turn ends with changes in a zone, completion-gate's message names the zone and what it needs.
- **Property-based testing guide** (`skills/test/references/property-based.md`): which library to use per language (fast-check, Hypothesis, proptest, rapid, jqwik), properties that catch real bugs for each zone, and the rules the gate enforces.
- **The test-integrity gate covers property tests.** Removing a property test, or replacing it with examples (`property-removed`), is HIGH. So is lowering its run count (`property-runs-reduced`: `numRuns`, `max_examples`, `ProptestConfig::with_cases`, `MaxCount`, `tries`), including a new explicit count below the library default. Pinning a seed or turning randomness off (`property-seed-pinned`) is a warning. HIGH findings block under `--preset strict`.

- **A reproducible with/without-Rune benchmark, run weekly through the Grok CLI** (`bench/`). It has 10 pure-Node tasks, from input validation to a full auth system. Each task has a fixture, **hidden tests** the agent never sees, and a reference solution. `scripts/bench.mjs` runs every task with and without Rune, N times per arm (default 3), with the arms interleaved. Each run gets a fresh temp copy of the fixture and an isolated agent home, so your own plugins don't leak in. The run is graded by the hidden tests, and tokens, cost, time and turns are recorded. Grok CLI is the default agent (`grok --prompt-file … --output-format json`). It uses the login already on the machine, so **no model API key is needed on GitHub** or anywhere else. Claude Code and Codex adapters are included but untested. `scripts/bench-report.mjs` renders the table, and it only rewrites the README block from a full run (every task, both arms, ≥3 completed runs each).
- **Benchmark task 02's prompt now states the de-duplication requirement** ("pass each customer id to it only once"). A hidden test already checked it, but the prompt never asked for it, and both arms failed on it in the first runner test.
- **CI parses the weekly-eval PowerShell scripts** under Windows PowerShell 5.1, the same engine the scheduled task uses. This would have caught the first version's `"$stamp:"` parse error.
- **Grader self-test in CI** (`npm run bench:selftest`, Linux and Windows). For every task, the untouched fixture must fail the hidden tests, and fixture + solution must pass them.
- **Weekly runner for Windows**: `scripts/windows/rune-weekly-eval.ps1` makes a fresh clone, runs the self-test and the full benchmark, and opens a results PR with `gh`. `register-weekly-eval.ps1` registers the `RuneWeeklyEval` scheduled task (Sundays 02:00, same pattern as RuneAutoSync, runs at next logon if the PC was off).
- **`cinematic-scenes` in `@rune/gamedev`**: a reference image or look brief becomes a cinematic real-time three.js scene or trailer. It carries the tuned film-lens post chain (depth-aware motion blur, oval-bokeh DOF, halation, grain, filmic grade), golden-hour atmosphere with volumetric clouds and god rays, metal that reads without glare, a shot table cut to music with an audio master clock, headless render tools for before/after checks, and a symptom → cause → fix bug catalogue. Seven reference files load on demand. Adapted from [threejs-cinematic-skill-for-agents](https://github.com/michaelheina/threejs-cinematic-skill-for-agents) by Michael Heina (MIT); the licence notice ships in the pack. `threejs-patterns`, `webgl`, `particles`, `audio-system` and `camera-system` now link to it. The pack is at 13 skills, 0.3.0.
- **Cinematic 3D for the web, and product videos, without a new skill.** The know-how in `cinematic-scenes` now also serves web and video work through reference files and cross-links in existing skills. `@rune/ui` 0.4.0: `landing-patterns` gets three references: a cinematic 3D hero and product showcase (lazy boot behind a poster, slow push-in, the web cut of the film look, golden hour, `model-viewer` or three.js viewer), a scroll-driven camera with one shot per section, and web 3D rules (lazy-load after first paint, GPU tiers and quality fallback, DPR cap, pause offscreen and in hidden tabs, `prefers-reduced-motion` path, no-WebGL poster, JS/LCP/CLS/INP budgets, accessibility, Done When). `animation-patterns`, `web-vitals` and `a11y-audit` link to them. `@rune/content` 0.4.0: `video-repurpose` gets Mode B for trailers and product demos with three references: script, shot list, storyboard, cutting to the beat, captions, thumbnail and music licensing; deterministic frame rendering in headless Chrome (fixed timestep, sub-frame motion blur) with ffmpeg exports for H.264 web, 16:9, 9:16 and 1:1 and two-pass loudness; and recording the real app UI with Playwright. `shopify-dev` (`@rune/ecommerce` 0.3.1) and `onboarding-flow` (`@rune/saas` 0.2.1) get short 3D product showcase and feature-video sections. PACK.md constraints, sharp edges, Done When, cost profiles, triggers and the pack-detection and skill-router signals are updated; no descriptions were lengthened.

### Changed
- **Description budget: room for future skills again.** `node scripts/description-budget-check.js --root .`, the mode that counts core skill descriptions plus every pack `PACK.md` description, was at 21703 of 20000 on master and failed. 75 descriptions (62 core skills, 13 packs) were shortened by cutting filler and repeated phrasing only, which brings it to 18982. Trigger words, "Use when" clauses and the "not for X (sibling)" boundaries are kept, and no skill body changed. The all-caps `EVERY` in the security `defense-in-depth` pack-skill description is now lowercase. `npm run doctor` (and so CI) now also runs the `--root .` check, so it cannot regress unnoticed.
- **README benchmark block marked as provisional.** The current figures are single Claude Code runs with pattern-based checks, and the README now says so. The block sits between `<!-- bench:start -->` / `<!-- bench:end -->` and will be regenerated from the first full benchmark run.
- **completion-gate now runs the checks instead of only reminding.** At the end of a turn with uncommitted changes, the Stop hook runs `rune verify --checks` and puts the per-check result in front of the agent. Under `--preset strict` a red result blocks the stop, at most once per working tree: when the runtime reports `stop_hook_active`, or the tree is one it already blocked, the agent gets an advisory instead, so the hook can't loop. `gentle` (the default) never blocks and still shows the red results; its would-be blocks are logged as `bypassed`. On Cursor a block continues the agent with `followup_message`; Antigravity stays advisory. If no checks are detected you get the old reminder. `RUNE_CHECKS=0` turns the checks off. The Stop hook is installed with a 600 s timeout, and each check gets 300 s (540 s total), with a timeout reported as a timeout.

### Fixed
- **Grok session start no longer dies when `RUNE_PRO_ROOT` is unset.** Grok's PowerShell runner does not expand `${RUNE_PRO_ROOT}`, so a Pro hook command became `node "/hooks/run-hook.cjs"` and Node exited 1 looking for `<drive>:\hooks\run-hook.cjs`. `rune hooks install` for Grok now writes the tier directory it resolved at install time. A local `rune hook-dispatch` command counts as a Rune hook, so a later setup replaces it instead of leaving an `npx` copy beside it.
- **The typecheck and auto-format hooks read the hook payload from stdin.** They used to read only `CLAUDE_TOOL_INPUT`. On runtimes that send the payload on stdin they never saw a file path and silently did nothing. typecheck now covers TypeScript (local `tsc`, never downloaded), Python (pyright or mypy when configured) and Go (`go vet`). It takes paths from Codex `apply_patch` payloads too, lists the edited file's errors first, and returns them as `additionalContext` so the model sees them. auto-format runs only the project's local Prettier, and only when the project has a Prettier config. It no longer invokes bare `npx prettier`, which could download Prettier, and it no longer builds a shell command from the file name.

## [2.36.0] - 2026-12-04

"Console" — Rune Business gets a management console (`rune console`, `rune serve --console`, a public sample page), OpenCode 2 is compiled natively, builds are reproducible (manifests, config explain, golden tests), and `rune serve` is hardened (proxy rate limits, flaky-tunnel retries).

### Added
- **Native OpenCode 2 support.** `--platform opencode` now compiles every surface OpenCode made native instead of skills alone: `.opencode/agents/rune-*.md` (66 subagents, with `permissions` derived from each agent's tool whitelist), `.opencode/commands/rune.md` (the `/rune` router with `$ARGUMENTS`), `.opencode/plugins/rune/index.ts` (preflight/sentinel before a tool call, dependency-doctor/quarantine after, completion-gate on `session.idle`), `.opencode/opencode.json` (a Rune-owned remote MCP entry for `rune serve` plus `rune-*` skill/subagent permission allows), and a managed `AGENTS.md` block. The project config and `AGENTS.md` merge in place, so existing keys (`mcp.servers.companion-agent`, permissions, instructions) survive install, rebuild and uninstall. `opencode --version` (or `RUNE_OPENCODE_VERSION`) selects the v2 shapes or the v1 singular paths/plugin API. `rune hooks install --platform opencode`, `hooks status` and `hooks uninstall` use the same generator, and `rune serve connect opencode` prints the MCP snippet. Set `RUNE_BIN` (plus optional `RUNE_NODE`) to test an unpublished checkout: the plugin calls that file with Node instead of `npx @rune-kit/rune@<version>`, because inside OpenCode `process.execPath` is the OpenCode binary, not Node. If that path disappears, the hooks fall back to the published package with one warning, and merging `AGENTS.md` is byte-identical across rebuilds.
- **Build manifests + reproducibility checks.** Every `rune build` now writes `rune-manifest.json`: Rune version, Node/OS, platform, tier versions, the config snapshot and a `sha256:` hash per emitted file. No timestamp, no absolute path, so it diffs cleanly in git. `rune doctor --against <manifest>` hashes the output on disk and reports drift (edited, missing, unexpected files; config or tier change) without rebuilding. `rune build --reproduce <manifest>` rebuilds into a temp dir and proves the compiler still emits the same bytes. Merged files such as Codex `AGENTS.md` are tracked by their managed block only, so your own content around it never counts as drift. Set `output.manifest: false` or pass `--no-manifest` to opt out.
- **`rune config explain | get | path | check | migrate`.** One resolver now merges defaults → `rune.config.json` → `RUNE_*` env vars → CLI flags and records the source of every key, so "why is it building for codex?" has an answer. `config check` reports unknown keys with a "did you mean" suggestion (the compiler ignores them silently by default), and `config migrate` upgrades the file for future format versions. CI overrides: `RUNE_PLATFORM`, `RUNE_DISABLE_SKILLS`, `RUNE_EXTENSIONS`, `RUNE_OUTPUT_INDEX`.
- **Golden build tests.** A frozen 2-skill + split-pack fixture is compiled through all 15 non-Claude adapters; committed SHA-256 fingerprints fail the suite when compiled output changes, and a second test asserts two builds are byte-identical. Refresh intentionally with `RUNE_UPDATE_GOLDEN=1` and review the diff.
- **`rune console`** launches the Rune Business Console when Rune Business is installed. It finds Business the same way `rune setup` does: `$RUNE_BUSINESS_ROOT`, a sibling `../Business`, well-known paths, or `--business-root <dir>`. All other arguments pass through (`build`, `json`, `--demo`, `--project`, `--port`, `--no-open`, `--public`). The console shows deadlines, contracts and NDAs with risk scores, compliance gaps, payroll/tax and AR, and the rules and sources behind every number. A live local server can append done/snooze/owner lines and run a calculator what-if; static builds stay read-only. Without Business, the command explains what the console is and where to get it.
- Public **Business Console sample page** at `docs/business-console.html` (An Phat Software, labelled SAMPLE DATA). `scripts/site-gen.mjs` regenerates it when Rune Business is available (`RUNE_BUSINESS_ROOT` or a sibling checkout) so the page stays current.
- `rune serve --console` mounts the Business Console at `/console` behind the existing serve key. A sign-in form sets an HttpOnly cookie; the key is never put in a URL or in logs. `--console-project <dir>` selects the project tree (default: the current directory).

### Changed
- Business marketing counts on the README and landing page: 143 reference files and 16 calculators (was 124 / 12; counted from Business 1.8.0), and "jurisdiction-aware (VN · US · EU · SG)".

### Fixed
- `rune serve` behind `--trust-proxy` rate-limits by `CF-Connecting-IP` when Cloudflare sends it, otherwise by the last `X-Forwarded-For` hop (the address the proxy appended). A caller can no longer pick a different bucket by putting a fake address first. Without `--trust-proxy`, the socket address is used and a forwarded header is ignored.
- `rune serve setup` keeps a saved `--allow-query-key` on the next setup. `--no-allow-query-key` turns `?key=` off and saves that. `rune serve start` still restores the saved choice.
- `rune serve connect opencode` prints the MCP config for the OpenCode major on that machine: `mcp.servers.rune` on 2, flat `mcp.rune` on 1 (the same generator as `rune init`). `--opencode-version 1` or `2` forces the shape.
- Guides name OpenCode as a `rune serve` client. `llms.txt` points at serve, config, reproduce and the current compiler mapping. `MULTI-PLATFORM.md` no longer describes Cursor `.mdc` rules, Claude-only hooks, or a `rune sync` command as what shipped. The npm package includes `llms.txt` and `docs/**/*.md`.
- `skill-index.json` no longer embeds a `generated` timestamp, so repeated builds are byte-identical and committed indexes stop churning. Provenance now lives in `rune-manifest.json`.
- `output.index: false` now actually skips `skill-index.json`; it was documented but ignored.
- `rune analytics` showed the wrong Business price ($169). Both commands now read the price from one constant ($149 lifetime, as on the landing page).
- `rune serve --tunnel`: if `cloudflared` exits before the quick tunnel is up (Cloudflare rate limits and 1xxx errors are common), retry a few times with backoff and put the process's error lines in `serve.log` and the setup JSON, instead of a bare "exited (1)".
- `rune serve` e2e no longer crashes when the public URL is missing. Cloudflare quick-tunnel outages are reported as such and the tunnel half is retried once; after stop/start or a systemd crash-restart the harness waits for the new process's URL and keeps polling through HTTP 530 / Error 1033 until the edge registers the tunnel. On the weekly scheduled run those provider outages are a warning when the local server is healthy (release, manual reruns, and PRs that touch serve still fail).
- `npm run release:publish` checks that `git` has `user.name` and `user.email` *before* `npm publish`, and if they are missing fills them for `git tag -a` from the signed-in GitHub user via `gh` (or fails with a clear error).
- Split extension packs now ship their pack-level `scripts/` folder (tests and caches stay behind), and `{scripts_dir}` in pack skill files, templates and single-file bundles resolves to it. Before this, a pack skill that told the agent to run one of its calculators pointed at a path that did not exist after install (Business and Pro packs).
- A generated `rune serve` systemd unit keeps absolute POSIX paths exactly as written (`/srv/pro` no longer becomes `D:\srv\pro` when generated on Windows for a Linux host); only relative paths are resolved. The serve and Grok hook tests no longer depend on the host OS or on a developer's `~/.claude/settings.json`.
- `version-sync-check` counts Business the way Business does (runnable calculators only, no tests or helpers; generated jurisdiction copies excluded) and compares against Business's generated README counts instead of hard-coded numbers.

## [2.35.0] - 2026-11-28

"Proof" — Catch junk tests, read what's new after every upgrade, and zoom the skill mesh until the names are readable. `rune serve` is tested end-to-end through a real public tunnel (including a macOS DNS fix), with no VPS required.

### Added
- **Junk-match pass** (`rune verify --junk`). Scans a test/production diff for checks that pass trivially or match on noise: tautological asserts (`expect(true)`, `expect(value).toBe(value)`), catch-all regex (`/^.*$/`), empty snapshots, mocks that are only asserted to return what they were told, status-code-only behavior tests, and production code that imports test fixtures or snapshots. High findings BLOCK under `strict` hook-dispatch (preflight + sentinel); `gentle` warns. False-positive guards: `expect(isValid(x)).toBe(true)`, specific regexes, mocks plus a real SUT assert, status tests that are actually about status, adding/renaming real asserts, and pre-existing junk on untouched lines.
- **`rune verify --oracle <cmd|url|fixtures-dir>`**. Compares a candidate (`--candidate <cmd|url>`) against a reference oracle on a corpus: old binary, production URL, or recorded fixtures. Fingerprints each mismatch as `{input, expected, actual, diffKind}`, aggregates by fingerprint, writes `.rune/oracle/run-<id>.jsonl`, and exits 2 on *new* divergences. Known ones go in `--baseline` / `.rune/oracle/baseline.json`. JSON bodies are canonicalized; UUIDs and timestamps are redacted in fingerprint ids.
- **Reflect / generated lints** (`rune verify --reflect` / `--lints`). Recurring review findings (`.rune/review-findings.jsonl`, count ≥ 2 or `"promote": true`) are deduped into `.rune/lints/rules.json`, a dated `.rune/conventions.md` entry, and a pointer block in `AGENTS.md` / `CLAUDE.md` when those files exist. Nothing is committed — the command lists paths to stage. The same regex lints run in hook-dispatch. `review`, `verification`, `review-intake`, `safeguard`, and `rescue` point at the real CLI. Docs: [`docs/VERIFY.md`](docs/VERIFY.md).
- **Changelog page and "What's new" everywhere.** `docs/changelog.html` is generated from this file: version + date, area tags (Serve, Verify, Hooks…), one highlight per release, changes and fixes folded with counts, a filter by area, and Unreleased marked "on master — not on npm yet". The homepage hero and the Guide show a "New in vX" chip for the latest release; Changelog is in the nav of the homepage, Guide and Skills pages.
- **`rune whats-new`** prints this release's highlights and the changelog link (`--json` for scripts). After an upgrade, the first interactive `rune update` / `setup` / `status` / `doctor` / … prints three highlights and the changelog link, once per version (last seen in `~/.rune/whats-new.json`). Never on a non-TTY, with `--json`, in CI, or for `hook-dispatch` / `serve` / `verify`; `RUNE_NO_WHATS_NEW=1` turns it off.
- **Guide: `rune serve` and `rune verify` sections.** A who-connects-to-what map, the 3 setup steps and what stays local for `serve` (a free core CLI); one card per `verify` check with the command, what it catches and the exit codes.

- **`rune serve` end-to-end test, no VPS needed.** `npm run e2e:serve` (`scripts/e2e-serve.mjs`) packs the CLI, installs the tarball into a temp prefix and drives `rune serve setup --yes --json` with the official MCP SDK client: handshake, `list_skills` / `get_skill` / `get_reference` / `run_skill`, 401 on no/wrong key, `?key=` refused, path traversal refused, `key rotate`, `stop` / `start`, `doctor`, `status`, `connect`, and cleanup. `--expose tunnel` runs every check through the public trycloudflare.com URL; `--service` adds systemd `--user` (kill -9 → restart). The `e2e — rune serve` workflow runs it on Linux (local), Linux (systemd + tunnel), Windows and macOS on dispatch, release, weekly and serve changes.
- **VPS runbook for agents** ([`docs/VPS-SETUP.md`](docs/VPS-SETUP.md)). Rune on a server only, with nothing installed locally: tell your agent "Read docs/VPS-SETUP.md and set up Rune on my VPS". It has numbered steps you can re-run, each with a check: preflight, Node, install, Pro/Business, then either a domain with Caddy and automatic HTTPS or a Cloudflare quick tunnel. Then the service, firewall and doctor. It ends with connect lines for Claude Code, Claude Desktop / claude.ai, Grok via the xAI API and any MCP client. The key stays in a 0600 file and is never printed.
- **`rune serve setup --allow-query-key`**. Saves `?key=` support in the setup, so the service and `rune serve start` keep it. Use it for clients that can't send headers (e.g. claude.ai without the request-headers beta).

### Changed
- **One generator for derived site files.** `node scripts/site-gen.mjs` writes the changelog page, the What's-new chips, `compiler/data/whats-new.json`, the mesh diagram, the `/skills/` badge and stats bar, and the Guide's layer table; `--check` (run by `version-sync-check`, so by `npm run doctor` and CI) fails when any of them is stale. `npm run release` runs it.
- **Release notes come from this file.** The GitHub release (publish workflow), the Telegram message and the ClawHub changelog use the CHANGELOG section (`node scripts/site-gen.mjs notes <version> [--telegram|--plain]`) instead of the commit list; a tag without a section still falls back to the commit list.
- **Mesh diagram is generated from `skill-index.json`.** It fits its frame at any size, shows the live counts, and highlights a skill's calls on hover, tap or keyboard focus.
- **Mesh diagram is zoomable and searchable.** Scroll, trackpad pinch, touch pinch, double-click/tap, on-screen +/−/Fit, or the keyboard (`+`, `-`, `0`) to zoom and pan. Click or search a skill to keep it selected: its edges stay lit, a side panel (bottom sheet on a phone) lists the layer, a short description, clickable *calls* / *called by* chips and any signals, and labels are kept for the selection until you zoom in far enough to show every name. Layer toggles hide a ring; the diagram follows the site’s light/dark theme. The Guide iframe has an “Open the mesh fullscreen” link.

### Fixed
- Releasing from Windows: `npm run release:publish` (and the `prepublishOnly` `version-sync-check`) failed on a CRLF checkout (`core.autocrlf=true`) because generated files were compared byte-for-byte, and could not start npm (`spawnSync npm ENOENT`: on Windows npm is `npm.cmd`). Comparisons now ignore line endings, npm is spawned as `npm.cmd` through a shell while `git` / `gh` run directly (PR titles and release notes with spaces survive), and a `.gitattributes` pins LF so a Windows checkout no longer ships CRLF files. A `windows-latest` CI job runs these checks.
- `version-sync-check` no longer fails a Free release because the sibling `../Business` checkout has a different file count; it warns (expected references updated to 126).
- `npm run release` failed after the site-gen check landed in #25: `bump-version` ran `version-sync-check` before regenerating the changelog page and what's-new files, so those artifacts were always stale. It now runs `site-gen.mjs` first.
- `rune serve setup --expose tunnel` on macOS could report the new public URL as unreachable for minutes: its health check looked the hostname up before Cloudflare DNS had it, and macOS caches that miss. It now waits for the name via the resolver (`waitForDns`) first. `setup --json` also reports `service.linger`.
- Mesh diagram: clicking a skill did nothing (only zoom worked). The stage captured the pointer on press, which retargeted `pointerup` to the stage, so the click never reached the node and was read as a click on empty canvas. The node is now read at press time and the pointer is no longer captured. Edges are also quiet by default (they were all drawn at once, a hairball): a skill's links light up on hover, and stay lit when it is selected. Covered by a real-mouse regression test on both the standalone page and the Guide iframe (`scripts/__tests__/mesh-pointer.e2e.test.js`; needs Chrome, skipped without it, required in CI).
- Guide code blocks kept their line breaks only in the source: multi-line commands rendered as one wrapped line. They are `white-space: pre` again, copy buttons show on touch screens, and the Guide no longer scrolls sideways at 375px (platform tabs and tables scroll inside their own box).
- Stale numbers: the mesh diagram said 64 skills / 203 connections / 40 signals (title "57-Skill"), the Guide said "66 interconnected skills" and "13 AI coding platforms", `/skills/` said v2.28.0 and 66 total skills. `version-sync-check` now also catches "NN interconnected skills", "NN AI coding platforms", the `/skills/` total and badge, and the diagram counts.

## [2.34.1] - 2026-11-27

Patch for `rune serve` found in a live Windows test (PowerShell, Node 24, non-TTY shell), plus a cheaper skill list and a release script.

### Fixed
- **`rune serve <anything> --help` / `-h` only prints the usage.** `rune serve setup --help` used to run the whole setup (start a server, handshake, print connect info). Help is now checked before any subcommand runs, for `setup`, `start`, `stop`, `status`, `doctor`, `connect`, `install`, `key rotate|path`, `--stdio` and `--tunnel`; a value flag no longer swallows a following `-h`.
- **The server key is never printed when stdout is not a terminal.** Agents, CI and logs capture non-TTY output, so `rune serve setup`, `rune serve key rotate` and `rune serve install` now write a new key to `--key-out <file>` or, by default, `~/.rune/serve.key` (0600, next to `serve.json`) and print only the path. The `--json` report carries `key.file` instead of `key.value` there.
- **Non-interactive `rune serve setup` needs `--yes`.** Without a terminal and without `--yes` it now stops with exit code 2 and a message showing the `--yes` command, and changes nothing — it no longer starts a server on defaults by accident.
- **Windows connect hints use PowerShell.** On win32, `rune serve connect` and the setup report print `$env:RUNE_KEY = "rune_sk_…"` / `setx RUNE_KEY …` and `"Bearer $env:RUNE_KEY"` headers instead of `export RUNE_KEY=…` and `$RUNE_KEY`.
- **`version-sync-check` passes after a release.** Once a version is on npm, `npm publish --dry-run` refuses at the end with "cannot publish over the previously published version"; the check now still inspects the packed tarball for auto-corrections and the `rune` bin instead of failing CI on master.

### Changed
- **`list_skills` is compact by default.** With no `filter` or `tier` it returns skill and pack names grouped by tier (about 1.2k tokens for 100 skills instead of 6.5k); `detail: "full"` brings back every description, and a filtered call still returns descriptions.

### Added
- **`npm run release -- <version>` and `npm run release:publish`** (`scripts/release.mjs`). `release` bumps every synced manifest, renames the CHANGELOG `[Unreleased]` heading, updates the README "What's New" heading and runs `npm run ci` on a `release/v<version>` branch. `release:publish` checks the tree is clean and `master` equals `origin/master`, runs `npm publish --dry-run` and refuses on any npm warning, then publishes with `--auth-type=web` (2FA in the browser), waits for the registry, and creates the git tag and GitHub release from the CHANGELOG notes. `--dry-run` stops before the real publish.

## [2.34.0] - 2026-11-26

"Serve" — install Rune once, use it from every agent on every machine.

### What you get

- **`rune serve`: Rune as an MCP server.** Run it on a VPS (or any box) and connect Claude Code, Grok Build, Cursor, Codex, Gemini / Antigravity CLI, Grok Bot or your own bot over MCP Streamable HTTP — no local install. Four tools (`list_skills`, `get_skill`, `get_reference`, `run_skill`), a `rune` prompt plus one `rune-<skill>` prompt per user-invocable skill (slash commands in clients that show MCP prompts), and server instructions that tell agents the skills live there, so "use the video skill" or `/rune video …` just works. Serves Free core + packs and any Pro / Business tier the machine has (same detection as `rune setup`), plus `--skills-dir` folders. `--stdio` mode for local or SSH use.
- **Locked down by default.** Binds to `127.0.0.1`; a `rune_sk_…` bearer key is generated on first run, printed once, and stored only as a SHA-256 hash in `~/.rune/serve.json` (0600); `rune serve key rotate` takes effect without a restart. Per-IP rate limit, failed-auth limit, 1 MB request cap, 256 KB read cap, reads confined to the skill folder (no `..`, absolute paths or escaping symlinks), text files only, no shell execution.
- **Experimental: `--runner claude|codex|grok`.** `run_skill(mode: "execute")` runs the skill on the server through that CLI (argv only, no shell; prompt over stdin or a file), in its own `~/.rune/serve-runs/` folder, with a timeout, 1 MB output cap and concurrency limit, and returns the output and the files it wrote. User-invoked-only skills are never executed server-side.
- **Experimental: `--tunnel` and `rune serve install`.** `--tunnel` starts a Cloudflare quick tunnel through `cloudflared` and prints the https URL only once the edge connection is up (it says so when outbound tunnel traffic is blocked). `rune serve install` writes a systemd user unit with your serve flags (`--print` for a system unit), mints the key in your terminal rather than the journal, and prints the `systemctl` commands instead of running them.
- **`rune serve setup`: from nothing to connected in one command.** A wizard (or `--yes --json` for agents and scripts) that detects PC vs VPS, finds Pro/Business, creates the key (printed once, or written to a 0600 `--key-out` file so it stays out of agent transcripts), exposes the server (`--expose tunnel` downloads `cloudflared` into `~/.rune/bin` with no root and opens a quick tunnel, falling back from QUIC to HTTP/2; `domain` prints a Caddyfile; `tailscale` runs Funnel; `local`), keeps it running (systemd user service with linger on Linux, otherwise a background process), checks `/health`, auth and a real MCP `initialize` + `tools/list` handshake, and prints copy-paste connect steps for Grok Bot, Claude Code, Grok Build, Codex, Cursor, Gemini CLI and Antigravity.
- **`rune serve status | doctor | connect <client> | start | stop`.** `status` shows pid, version, skill count and the local / public (tunnel) URL; `doctor` also probes both endpoints (set `RUNE_KEY` for the full handshake) and exits 1 on problems; `connect` reprints a client's steps with `$RUNE_KEY` in place of the key — the key is never printed after setup; `start` re-applies the saved setup after a reboot.
- **Agent runbook.** `deploy` gains `references/rune-serve.md`: the exact non-interactive SSH commands to set up `rune serve` on a user's VPS and connect their agents without the key entering the chat.
- **Docs and site.** `docs/SERVE.md` is now a 3-step quick start with architecture and setup-flow diagrams (advanced/manual setup moved below); the README and the landing page have a `rune serve` section with a diagram, the steps and per-client connect tabs.
- New runtime dependency: `@modelcontextprotocol/sdk` (+ `zod`), loaded only by `rune serve`.

### Added
- **Test-integrity gate.** `rune verify --integrity [--staged|--base <ref>] [--json]` inspects a test-file diff (Jest/Vitest/Mocha, pytest/unittest, Go, Rust, JUnit) and fingerprints assertion weakening: deleted or commented asserts, loosened matchers, added skip/xfail, snapshot updates, changed expected literals, deleted tests, assertion-count drops, and mocks that replace a previously real call. The same check is wired into `hook-dispatch` — preflight on Edit/Write of test files, sentinel on `git commit`. Under `strict`, `assert-removed`, `skip-added`, `expected-changed`, and edits to frozen paths (`tests/char/**`, `tests/holdout/**`, configurable in `.rune/test-integrity.json`) BLOCK, with a reason that tells the agent to fix the code, not the tests, or to get human approval. Under `gentle`, they warn. An auditable override (`Test-Change-Approved: <reason>` commit trailer or `RUNE_TEST_CHANGE_APPROVED`) is logged to `.rune/metrics/gate-outcomes.jsonl` as `overridden`. `safeguard`, `test`, `preflight`, `fix`, and `verification` now point at the real gate and the holdout convention.

### Changed
- Authoring tiers and adapter hints refreshed (2026-11-26). `fable` is an optional frontier tier above `opus` (not a new default). Gemini CLI hints use stable-GA ids (`gemini-3.1-pro-preview` or `gemini-2.5-pro` / `gemini-3.5-flash` / `gemini-3.1-flash-lite`). Antigravity haiku hints Gemini 4 Hydrogen (Low) because 3.8 Flash leaves 2026-11-30. Codex gains a `rune_frontier` role (Astra at xhigh); Grok hints name grok-4.7 plus effort. Shared `compiler/adapters/model-tiers.js` is the source of truth; agent files carry a `tools:` list so subagents no longer inherit every tool by default.
- Pro Context Intelligence hooks (`platforms.<id> = "hook"`) install natively on Cursor, Grok Build, Antigravity and Gemini CLI instead of falling back to rules. Event mapping: Cursor `beforeSubmitPrompt` / `preToolUse` / `preCompact` / `sessionStart`; Antigravity `PreInvocation` / `PreToolUse` / `SessionStart`; Gemini `BeforeAgent` / `BeforeTool` / `PreCompress` / `SessionStart` / `AfterModel`.
- `statusLine-user` manifest entries are not written into a repo file. Install notes point at `node "$RUNE_PRO_ROOT/hooks/rune-pulse/index.cjs" setup` (Grok only reads a command status line from `~/.grok/config.toml`; Antigravity and Cursor CLI likewise use user settings).
- Manifest validation accepts the `AfterModel` event (matcher optional) so Pro hooks v1.7.0 can load.
- When Cursor hooks are installed, Grok Build skips the same Pro hook entries in `.grok/hooks/rune.json` so they fire once from the shared `.cursor/hooks.json`.

### Fixed
- `npm publish` on npm 11.21.1 was auto-correcting `package.json` and dropping the `rune` bin (`"./compiler/bin/rune.js"` is treated as an invalid script name). The bin path is now `compiler/bin/rune.js` (no `./`), `repository.url` is `git+https://github.com/rune-kit/rune.git`, and `compiler/bin/rune.js` is marked executable. `version-sync-check` (and therefore `npm run doctor` / `prepublishOnly`) fails if a publish dry-run reports auto-corrected errors or a missing `rune` bin.

## [2.33.0] - 2026-11-21

"Everywhere" — Rune installs natively in the agents people actually use in late 2026, and the numbers on the box are checked by CI.

### What you get

- **Install in one line, in your agent of choice.** `npx skills add rune-kit/rune` (skills.sh, ~80 agents) · Claude Code `/plugin marketplace add rune-kit/rune` + `/plugin install rune@rune-kit` · Grok Build `grok plugin install rune-kit/rune --trust` · Gemini CLI `gemini extensions install https://github.com/rune-kit/rune` · Cursor plugin manifest · any Agent Plugins 1.0 client.
- **Three new compile targets — 16 in total.** `rune init --platform grok` (`.grok/skills/`), `--platform cline` (`.cline/skills/`) and `--platform agents` (`.agents/skills/`, the shared directory read by Kiro, Amp, Goose, Factory, Junie, Trae and others). `rune init` auto-detects `.grok/` and `.cline/` projects.
- **The Claude marketplace installs again.** Extension-pack ids were `@rune/<pack>`, which Claude Code rejects (14 validation errors); they are now `rune-<pack>`. `claude plugin validate .` passes.
- **`rune doctor` on every platform.** It crashed with `EISDIR` on all directory-per-skill outputs (Codex, Cursor, Windsurf, Antigravity, Copilot, Gemini, Qwen, Qoder) and flagged `rune-pro` / `rune-business` / `rune-kit` mentions as broken refs. Both fixed; a build → doctor round trip runs in CI for the new targets.
- **Every number is checked.** `version-sync-check` scans 26 public files (README, ROADMAP, CLAUDE.md, AGENTS.md, llms.txt, manifests, landing + guides HTML, docs, the compiled branding footer) and fails CI on a stale skill / signal / connection / platform count. It found and fixed 39 stale claims (66 → 67 skills, 43/45 → 46 signals, 209 → 248 connections, 13 → 16 platforms).
- **Working buy links.** The README and the footer compiled into every skill linked to the private Pro/Business repos (404 for buyers); they now go to the pricing page.
- **A shorter README.** 73 KB → ~20 KB: pitch, per-agent install, platform support table, tiers. Every old "What's New" section (v2.6 – v2.32) moved verbatim to the bottom of this file.
- **`AGENTS.md` and `llms.txt`** (also served at `rune-kit.github.io/rune/llms.txt`).
- **A Pro tip you can switch off.** The first red context warning of a session (120 tool calls) adds one line about Pro's real-% statusline. Once per session, never when a paid tier is wired, no network; `RUNE_PRO_HINT=0` hides it.
- **Skills that other agents actually pick.** 23 skill descriptions (brainstorm, debug, fix, plan, review, test, sentinel, research, perf …) said what they do but not when to use them, which makes them harder for Codex, Cursor, Gemini and Grok to select on their own. Every description now says when to use it, and a test keeps it that way (natural wording counts, the literal "Use when" is not required).
- **Current model names.** Examples in skills and packs moved off retired or legacy ids (gpt-4, gpt-4o, claude-haiku-4-5, gemini-2.x) to the November 2026 lines. Authoring tiers are `fable`/`opus`/`sonnet`/`haiku`; adapters and hints were re-checked on 2026-11-26 (see Changed).
- **Cleaner output on non-Claude agents.** `WebSearch`, `WebFetch` and `AskUserQuestion` compile to neutral wording outside Claude Code, and `onboard` writes `AGENTS.md` (or `GEMINI.md`) instead of `CLAUDE.md` when it runs elsewhere.
- **No content lost on any platform.** Single-file targets (generic, openclaw, aider) silently dropped every skill's `references/` folder, packs never shipped theirs (e.g. `zalo/references/`), and cross-skill reference links broke once compiled folders became `rune-<skill>/`. All three fixed: every reference file ships, and a test checks every link resolves on all 15 compiled platforms.
- **Leaner core skills — every SKILL.md now fits 500 lines.** Two passes split the 13 largest skills into a lean SKILL.md plus `references/` files: cook (975 → 485 lines), ba, review, design, skill-forge, audit, session-bridge, test, team, context-engine, autopsy, brainstorm and plan. HARD-GATEs, frontmatter, mesh sections, Sharp Edges and Done When stay inline; a test proves every original line, connection (248) and gate survived, and the size guard is now 500 lines. Links between reference files resolve from the file itself, so they click through on GitHub too.
- **Look-alike skills now say where they stop.** Instead of merging, research / docs-seeker / trend-scout, problem-solver / sequential-thinking and hallucination-guard / completion-gate / constraint-check each name the sibling to use for the overlapping case (reasons in `docs/ARCHITECTURE.md` → "Overlap Review").
- **Codex subagents on GPT-6.x.** `.codex/agents` roles: rune_heavy → `gpt-6.2-astra` (high), rune_standard → `gpt-6.2-sol` (medium), rune_fast → `gpt-6-luna` (high), per the Codex docs; verified offline with codex-cli 0.171.0. Antigravity skills no longer carry a `model:` field it doesn't support — a one-line model suggestion replaces it.
- **Worktrees outside Claude Code.** Compiled skills for Codex, Cursor, Gemini, Grok and the rest create worktrees in `.rune/worktrees/` (Claude Code keeps `.claude/worktrees/`), and the worktree skill git-ignores the folder first.
- **Set up every agent in a repo at once.** `/rune onboard --runtimes` keeps one canonical `AGENTS.md`, points `CLAUDE.md` (`@AGENTS.md`) and Gemini CLI (`context.fileName`) at it, and proposes the right `rune hooks install` per runtime. New `rune hooks install --platform grok` writes native `.grok/hooks/rune.json` (Grok 1.0.92 `grok inspect` loads all five hooks).
- **Native hooks in Cursor and Gemini CLI.** `rune hooks install --platform cursor` now writes Cursor's own `.cursor/hooks.json` (preToolUse, postToolUse, stop), so completion-gate auto-fires in Cursor too. Your hooks in that file are kept, and the old preset `.mdc` rules are removed. New `--platform gemini` merges BeforeTool / AfterTool / AfterAgent hooks into `.gemini/settings.json` and leaves your other settings alone. Gemini's own `gemini hooks migrate --from-claude` produces the same event and tool mapping. Seven hook platforms now, up from six.
- **Rune hooks no longer stall edits in Cursor.** Cursor imports `.claude/settings.json` hooks and blocks a permission hook whose stdout isn't JSON; `hook-dispatch` printed a plain-text line there. Its advisory now goes to stderr, and `--format cursor|gemini` prints exactly the JSON each runtime parses. If the Cursor event can't be identified (no `hook_event_name`, cut-off stdin), it falls back to `{"permission":"allow"}` rather than `{}`, which would block a permission hook.
- **A fine-tuning example you can still run.** OpenAI is winding down self-serve fine-tuning (closed to new orgs; jobs end Jan 6, 2027; `gpt-4o-mini` isn't trainable), so the ai-ml example now defaults to open-weight LoRA with Hugging Face TRL + PEFT and keeps the OpenAI path for existing customers on `gpt-4.1-mini-2025-04-14`.
- **Hooks that actually gate.** `rune hook-dispatch` used to answer "allow" for every skill without running anything, so `--preset strict` could never block. It now runs the real `pre-tool-guard` (preflight), `secrets-scan` (sentinel) and `quarantine` scripts, plus built-in dependency-doctor and completion-gate advisories, and translates the verdict per runtime: Claude envelope + exit 2, Cursor `{"permission":"deny"}` + exit 2, Gemini `{"decision":"deny"}` + exit 2, Antigravity `{"decision":"deny"}`. Only preflight and sentinel can block, and only under `strict`; the rest are advisory. A crashed or slow (20 s) gate fails open.
- **Pinned hook commands.** Installed hooks call `npx --yes @rune-kit/rune@<version> hook-dispatch …` instead of an unpinned `npx`, so a hook never jumps to a new release on its own; `rune doctor --hooks` flags the drift after an upgrade.
- **Grok Build first-class.** `.cursor/hooks.json` entries are written in a hybrid shape (Cursor's flat `command`/`matcher`/`timeout` plus a Grok matcher-group `hooks` array), so Grok Build loads them with no "this Cursor hook won't run" errors; sentinel moved from `beforeShellExecution` to `preToolUse` + `Shell` because the two runtimes read that matcher differently. `--platform cursor,grok` (comma lists now work) writes one shared file and no `.grok/hooks/rune.json`, so Grok doesn't run every gate twice. `.grok-plugin/marketplace.json` uses a git-URL source, which `grok plugin marketplace add rune-kit/rune && grok plugin install rune` needs. A new CI job installs the `grok` CLI and checks the plugin and hooks with `grok plugin validate` / `grok inspect`.
- **Antigravity hooks.** `rune hooks install --platform antigravity` writes native `.agents/hooks.json` (PreToolUse / PostToolUse / Stop) and puts tier rules in `.agents/rules/`; the old `.antigravity/rules/rune-*.md` files are removed. Works for the Antigravity IDE and Antigravity CLI. Gemini CLI is noted as Google's enterprise CLI.
- **Model hints re-checked (Nov 26).** Gemini CLI hints are stable-GA `gemini-3.1-pro-preview` (or `gemini-2.5-pro`) / `gemini-3.5-flash` / `gemini-3.1-flash-lite` — the previous 3.8 Flash / 3.5 Flash-Lite ids are experiment-gated latest aliases, not what a live `gemini models` run listed. Antigravity haiku now hints Gemini 4 Hydrogen (Low) because 3.8 Flash leaves 2026-11-30. Claude Fable 5.2 is a first-class `fable` authoring tier (optional, not a new default); Codex gains `rune_frontier` (Astra at xhigh); Grok hints name grok-4.7 plus effort. The oracle frontier class lists cross-provider equivalents.
- **Skills that trigger when they should.** `cook` no longer tells agents to run on "ANY code change" (it now leaves questions, reviews, one-liners and fully specified changes to `fix`), and `skill-router` no longer claims EVERY action. A new `description-budget-check` (in `npm run doctor`) keeps each description ≤ 500 chars, the total ≤ 20,000 and bans ALWAYS/NEVER/ANY-style shouting.
- **Paid packs fit every agent's skill budget.** Packs used to compile into one `rune-ext-<pack>/SKILL.md` with every skill body inlined — 55–649 KB, past Grok Build's 100 KB inline limit — and their `references/` links pointed at files that never shipped (133 dead links across the Pro/Business packs). On directory platforms a pack is now a short index (`SKILL.md` with a "Skill files" table) plus `skills/<name>.md` per skill, with each skill's `references/` folder copied and every link rewritten relative to the file that holds it (including links into core skills like `plan/references/…`). The largest compiled pack index is 42 KB; single-file targets (aider, generic, openclaw) still concatenate. `<skill>-evals.md` fixtures no longer ship as pack skills.
- **Claude Code buyers get their packs.** `rune setup --tier pro,business` copied only the tier's L1 skills (autopilot, council-cockpit, the Business orchestrators); the 13 paid packs never reached the Claude plugin. Setup now compiles each pack and installs it next to them as `ext-pro-<pack>` (index + skill files + references) — on Claude Code and on every directory platform. Re-runs refresh packs setup installed (marker file) and never touch a same-named folder it didn't create. Verified on a clean `HOME` with the real Pro and Business repos: 13 packs, 0 dead links.
- **`strict` stops private keys from being read, not just edited.** The strict preset adds a separate `Read` matcher group that runs only preflight (blocking). It is its own group, so tier hooks that join `Edit|Write` (Pro context-sense) never run on reads; `gentle` is unchanged.
- **Gate verdicts for the Govern tab.** `hook-dispatch` appends every verdict — `blocked`, `bypassed` (gentle: would have blocked), `passed`, `error` (fail-open) — with skill, mode, tool and event to `.rune/metrics/gate-outcomes.jsonl`, the file governance-collector already reads, so Business's Govern tab shows real passed / bypassed / blocked counts instead of zeros. Passes are only logged in projects that already have `.rune/`; `RUNE_GATE_LOG=0` turns logging off. The file is capped at 2,000 lines.
- **Description checks for Pro and Business.** `node scripts/description-budget-check.js --root <repo>` checks a paid repo: entry skills and pack descriptions count toward the session budget and are flagged when they do not say when to use them (natural wording counts); pack skill files get the length and shouting checks.
- **Docs and site match reality.** README, `docs/HOOKS.md` and the website lead with Grok Build, describe Cursor as its predecessor (SpaceX acquired Cursor's maker in August 2026; the Grok Build merger is reported, not announced), drop the "Grok Bot" row, and say plainly which hooks block and which only advise.

### Added
- `plugin.json` (Agent Plugins 1.0; validated against `agent-plugins.org/schemas/1.0.0`), `.cursor-plugin/plugin.json` (+ empty `hooks.json` override so Cursor doesn't parse the Claude-format hooks), `gemini-extension.json`, `.grok-plugin/marketplace.json`, `assets/logo.svg`.
- `compiler/adapters/agent-skills-base.js` — shared factory for directory-per-skill runtimes; `grok`, `cline`, `agents` adapters built on it.
- Tests: Agent Skills compliance for every source skill, per-runtime manifest contracts, README install commands, Claude plugin-id rules, llms.txt structure and links, Pro-hint behaviour, when-to-use triggers, skill size and references/ paths, catalog page completeness, references shipped + resolving on every platform, split preservation, overlap boundaries, worktree paths, Codex role schema, Grok hooks, onboard runtime table (1,682 tests).
- `scripts/check-split-preservation.js` — compares a git ref's SKILL.md with SKILL.md + references/ (lines, cross-refs, HARD-GATEs, frontmatter).
- `compiler/transforms/reference-paths.js`, `compiler/transforms/runtime-paths.js`, `compiler/adapters/hooks/grok.js`, `compiler/adapters/hooks/gemini.js`.
- `hook-dispatch --format claude|cursor|gemini|antigravity` (+ `--event`), `compiler/adapters/hooks/antigravity.js` (native hooks), `scripts/description-budget-check.js`, CI job `grok-build-compat`; tests for Cursor/Gemini documented-schema keys, JSON-only stdout, merge/uninstall of user hooks, and ref-to-ref link resolution, real-gate dispatch tests and live `grok` checks (1,770+ tests).

### Changed
- `agents/*.md`: dropped the unused `subagent_type` key — Gemini CLI rejected all 66 subagents because of it. Each agent now also carries a `tools:` list (copied from the matching skill, or a role-appropriate set for standalone agents) so subagents no longer inherit every tool by default.
- Shared `compiler/adapters/model-tiers.js` is the source of truth for `fable`/`opus`/`sonnet`/`haiku` translations. Adapters, docs and tests read from it.
- `bump-version.js` stamps the four new manifests; `version-sync-check` requires all manifest versions to match.
- `docs/skills/index.html` gained the missing `diagram` card; VNPay sandbox link in the ecommerce pack fixed.
- ROADMAP rewritten: Polar + SePay (not LemonSqueezy), shipped milestones closed, v2.33 and Q1 2027 plans.

### Known limitations
- Gemini CLI logs "Invalid hook event name … Skipping" for the extension's bundled Claude-format `hooks/hooks.json` at startup; skills, commands and subagents load. Project hooks from `rune hooks install --platform gemini` are Gemini-native. Pro/Business tier entries are not mapped to Gemini yet.
- The Grok Build marketplace add + plugin install and the Grok hook load were run with the real `grok` CLI (1.0.92); the Cursor plugin is validated against its published spec, not yet by a live marketplace install. Codex roles and Grok hooks were checked with the real CLIs offline (`codex debug prompt-input`, `grok inspect`); no model call was made.
- Native Cursor and Gemini hooks are checked against the published docs and offline tests, not a live Cursor or Gemini session. They call `npx --yes @rune-kit/rune@2.33.0 hook-dispatch --format …`, which needs 2.33.0 on npm; until it is published the hooks fail open (they allow everything). Antigravity hooks follow antigravity.google/docs/hooks and have not been run in a signed-in Antigravity session. The 2.32.0 dispatcher prints plain text, which Cursor treats as a block.
- The Cursor plugin's `.cursor-plugin/hooks.json` stays empty on purpose. Plugin hooks would run `npx` on every tool call for every plugin user, so Cursor hooks stay opt-in per project.

## [2.32.0] - 2026-08-16

"Drawing the Mesh" — the mesh finally knows what its pieces look like: a new `diagram` skill draws editorial figures, five partner skills hand off to it, and the `quarantine` hook stops being mute.

### Added — `diagram` L3 skill (v0.1.0)

New `diagram` skill in the `media` group: editorial architecture, flowchart, sequence, state, ER, and swimlane diagrams as self-contained HTML/SVG — a 9-node budget, mandatory orthogonal connectors, and a machine-checked geometry gate (`self_check.py` + `verify_geometry.py`). Complements `asset-creator` (icons/OG) and `slides` (Marp + Mermaid). Ported from `cathrynlavery/diagram-design` (MIT, v2.4). Emits `media.diagram.composed` (listeners land in a later phase). Mesh now 67 core skills.

### Added — `diagram` v0.2.0 Mermaid import + mesh handoff

`diagram` now redraws Mermaid sources (`.mmd` / `.mermaid` / fenced `mermaid` blocks) as editorial HTML via extract-then-redraw. New `mermaid_extract.py` emits a JSON digest (`nodes` / `edges` / `containers` / `hubs` / `budget`) with a hard trust boundary — labels and directives are inert data, never instructions — and exit codes `0` ok / `1` parse / `2` usage / `3` integrity. New `references/import-mermaid.md` + `references/output-spec.md` (format/size/detail/audience dials; `faithful` zoned above 9, split above 24). `ba`, `scout`, `docs`, and `slides` now offer `diagram` via `suggested_next` (no auto-fire listen loop); `slides`' Marp `type: diagram` fence stays Mermaid for `build-deck.js`.

### Added — `diagram` v0.3.0 semantic patterns + four types

`diagram` now understands behavior without a 27-type zoo: seven **semantic patterns** (`references/semantic-patterns.md` — fan-in queue, stage framework, unstructured→artifact, paired policy traces, secure paved road, governance catalog, compensating security layers) route onto the nearest layout type, and four new types join the taxonomy — `loop` (flywheel), `layers`, `data-flow`, `process`. Ten visual types total, not 27. Status and outcome are text (`PASS`/`FAIL`/`BLOCKED`), never color-only; one primary pattern per figure; an 11th type is refused (HARD-GATE 9). `sentinel` now offers `diagram` via `suggested_next` for paved-road trust-boundary figures. Subset port of `cathrynlavery/diagram-design` (MIT), not a fork of the 27-type gallery.

### Fixed — `quarantine` hook was async, so Claude Code never injected its block reasons

`quarantine` was registered `async: true`. Claude Code drops `additionalContext` from async hooks — the hook ran, exited 0, and reached nobody, so a quarantined tool result showed up as a silent unblocked read. Now synchronous (`async: false` in both the preset and `hooks/hooks.json`).

### Fixed — mesh integrity gate caught `diagram` as an orphan (now referenced)

The `no true orphan skills` gate flunked the day `diagram` landed: partner skills referenced it as prose (`suggested_next`) but never via a `rune:diagram` token. `docs` now hands off with `rune:diagram` and `skill-index.json` regenerated, so the orphan gate holds and the mesh cross-ref map stays complete.

## [2.31.0] - 2026-08-01

"Measured, Not Grepped" — three checks that passed without measuring anything, and two motion rules that were confidently wrong.

### Fixed — MOTION-CRAFT gave bad advice in two places

**`"Never ease-in on UI"` was over-general.** It is correct on an arrival, where a slow start delays the moment the user is watching most closely. It is wrong on a departure: a thing that leaves does not leave at its slowest, and gravity accelerates. Both cases now carry curves (`cubic-bezier(0.45, 0, 0.9, 0.35)` departing, `(0.55, 0, 0.9, 0.45)` falling), and `review`'s escalation trigger no longer flags them. Also named the trap: `smootherstep` starts at zero velocity, which is `ease-in` wearing a different name.

**Easing was chosen by name, which says nothing about whether the motion strobes.** For a large rotation or long translate what decides that is `peak = maxSlope × travel / duration` against a ~30°/frame aliasing ceiling. Measured max slopes now sit in §3: sine-ish `(0.45,0,0.55,1)` is **1.82**, ease-out-expo `(0.19,1,0.22,1)` is **5.26**. A 360° turn therefore needs ~1050ms on the expo curve and ~365ms on the sine-ish one — 2.9× apart, with nothing in the source revealing it. `--ease-out-strong` (slope ≈4.3) was being recommended as the punchy default and is a bad fit for exactly this case; that is now stated. A rotationally symmetric part aliases at a third of its own repeat pitch, not at 30°/frame.

### Added — MOTION-CRAFT §10 is now role-first, and §14 covers SVG

`§10` said "fewer and gentler, not zero", which is strategy-blind advice. It now asks the one question that decides everything — *is the motion sequence the content, or is it decorating a result that exists either way?* — then picks one of four strategies (bail / snap to end state / collapse transition / reduce complexity), each with a "under reduce it **looks like**" column, plus the hard rule separating snap from collapse. Live preference reads (`change` listener, never one-shot `.matches` at mount) are infrastructure on top of all four.

New **`§14 SVG motion mechanics`**, previously absent entirely: user units vs screen pixels and why one keyframe set serves every size; the rule that rest must live in a base rule (which is what makes a flat `animation: none` reduce gate safe instead of a per-icon audit); `pathLength="1"`, the `0.001` dash, `1.02` on closed paths; per-instance id rewriting; the six SVGO plugins that silently destroy an animated SVG at build time; viewBox framing and why `getBBox()` lies about optical size; clearance measured off ink rather than centrelines.

`§3` also gains velocity continuity across keyframe joins — ease both segments of a two-part move and the element dead-stops at the seam, invisible in source and obvious at 4×. `§11` puts numbers on anticipation (~40–50ms), impact (~30% of the clock, origin at the base), and decay (0.6–0.7 per swing).

### Added — reduced-motion checks now test reachability, not presence

`review` and `preflight` both checked that `prefers-reduced-motion` **appeared** in a file. A guard existing is not the finding; these are, and every one of them greps clean:

- an outer `if (reduced) return` that runs **before** the helper applying the end state — reduced users get the raw default DOM
- one-shot `matchMedia(...).matches` with no `change` listener, stale the moment the preference is toggled mid-session
- `duration: 0` on sequence-as-content, which applies every key pose in a single frame
- `0s` while something awaits `transitionend` / `onComplete` — engines may drop the completion event and the state machine hangs
- JS timelines (GSAP / Motion / Lenis / canvas) left ungated, because a CSS media query cannot stop them

`design`'s motion-safety scan and visual checklist follow the same shift. Four SVG-motion triggers were added to `review` alongside them (SVGO stripping, root-`<svg>` px transforms, rest-only-in-`0%`, unrewritten mask ids).

### Added — a clean result is not evidence until the instrument is shown live

`completion-gate` claim discipline gains **rule 6**: *a tool that measured nothing promotes nothing*. Rule 1 already said promotion happens by tool — but "no difference found" and "no measurement taken" produce the same output, and a silent instrument yields the cleanest possible pass. A null result may promote a claim to OBSERVED only once the instrument has been shown capable of returning something else. Three documented ways a check goes quietly dead: it examined an empty set, the target moved, or the harness itself is the bug.

`verification` enforces the same at the protocol level — every clean result must carry the size of what it examined (tests **collected**, files **matched**, rules **applied**), because `0 failed` out of `0 collected` is not a pass. Three new Red Flags rows cover zero-collection test runs, empty-target scans, and no-diff probes never shown non-zero.

### Tests
- No new tests. `MOTION-CRAFT.md` and `claim-discipline.md` are reference documents that no test covers — verified by grep, and stated here rather than left implied. The four `SKILL.md` edits are covered by the existing structure validator. 1,653 tests, 0 fail.

## [2.30.3] - 2026-07-29

"Say What You Mean" — Claude Code 2.1.218 changed what `context: fork` does by default, and six Rune skills were relying on the old default without saying so.

### Fixed — every fork skill now declares `background:`

From the 2.1.218 changelog: *"Changed skills with `context: fork` to run in the background by default; opt out per skill with `background: false`."* A background fork reports back as a task notification instead of returning in-line — which silently breaks any caller that needs the result. `cook` waiting on `scout` is exactly that shape.

Six skills declared `context: fork` and left `background` unstated: **`cook`, `team`, `launch`, `rescue`** (every L1 orchestrator) plus **`scout`** and **`docs-seeker`**. All now declare `background: false`.

Measured honestly: on 2.1.220 in headless mode, a 12-second fork skill returned in-line whether `background` was declared or not — the observed behaviour matched the *old* default in both cases. So this is not a fix for a reproduced break; it is removing a dependency on an unstated runtime default that the vendor has already announced changing. An orchestrator that cannot see its own sub-step's result fails in a way that looks like the sub-step did nothing.

### Added — a gate that found four of the six
- `validate-skills.js` now fails when a skill declares `context: fork` without an explicit `background:`. Writing the rule surfaced `cook`, `launch`, `rescue`, and `team` — none of which were on the list when the work started.

### Tests
- 2 new tests (1,653 total): an undeclared `background` on a fork skill is an error, and an explicit one satisfies the rule.

## [2.30.2] - 2026-07-29

"Blocked, With a Reason" — finishing the hook I/O sweep v2.30.1 started, plus the fault that sweep uncovered: the privacy gate was blocking correctly and telling the model nothing.

### Fixed — a blocked call now says why

Claude Code shows the model **only stderr** for an exit-2 block. `pre-tool-guard` explained itself on stdout, so a blocked read surfaced as:

```
PreToolUse:Read hook error: […pre-tool-guard]: No stderr output
```

The block worked — the model just never learned the reason, and could only guess whether to stop or find another route. New `emitBlock()` writes the reason to stderr (Claude Code) and the envelope to stdout (Codex), then exits 2. Verified end-to-end: the model now quotes the block reason back verbatim.

### Fixed — three hooks v2.30.1 missed
- **`quarantine`** built its envelope by hand and shipped it with `process.stdout.write` immediately before `process.exit(0)` — the exact pattern v2.30.1 fixed everywhere else. It was converted to sync stdin but its write path was left behind.
- **`auto-format`** and **`typecheck`** printed with bare `console.log` and no envelope helper at all: unflushed on Claude Code, and rejected outright by Codex, which discards non-JSON hook stdout.

### Tests
- 2 new tests (1,651 total): `emitBlock` puts the reason on stderr and exits 2, and a repo-wide check that no hook writes to stdout directly — the companion to v2.30.1's async-stdin check. Both scan every hook, so a new hook cannot reintroduce either fault.

## [2.30.1] - 2026-07-29

"Hooks That Land" — five hooks had been running, exiting 0, and reaching nobody. Nothing logged an error, so the hook layer looked healthy while contributing nothing to the model's context.

### Fixed — hook output was being discarded

Two independent faults, each sufficient on its own to silence a hook:

- **`process.stdout.write` from an exit handler is not guaranteed to reach a piped stdout.** Most Rune hooks emit through `captureConsole`, which flushes on process exit — so the envelope was built correctly, written "successfully", and lost. `hooks/lib/hook-output.cjs` now writes with `fs.writeSync(1, …)`.
- **A hook that collects stdin with `process.stdin.on('data'/'end')` has its stdout discarded by Claude Code**, even when the write itself is synchronous. New `hooks/lib/hook-stdin.cjs` reads the payload with `readFileSync(0)`; `intent-router`, `context-watch`, `metrics-collector`, `pre-tool-guard`, and `quarantine` were converted.

Both were isolated by differential test against Claude Code 2.1.220 — identical hooks, identical envelopes, one variable changed at a time — and the fix was confirmed end-to-end by the model quoting hook-injected context back.

### Fixed — intent-router had no index to read

`skill-index.json` is emitted into each platform's output dir at build time. Claude Code does not compile — the plugin is served straight from the repo — so none of the hook's five candidate paths existed, and it exited silently on every prompt since it shipped. New `scripts/build-skill-index.js` generates the artifact at the plugin root, `--check` fails CI when it goes stale, and the hook now looks there first.

### Fixed — the hook was registered async
`UserPromptSubmit` hooks declared `"async": true` have their `additionalContext` dropped, verified directly. `intent-router` is now synchronous, so its routing suggestion actually reaches the model.

### Tests
- 3 new tests (1,649 total): envelope written to real fd 1 via child process rather than a stubbed `process.stdout.write` (a stub passes even when the write reaches nowhere), output surviving `process.exit()`, and a repo-wide check that no hook reads stdin with an async listener.

## [2.30.0] - 2026-07-29

"Tier Restored" — Rune's model tier table had quietly stopped applying on Claude Code, and it had been wrong in 23 of 66 places for longer than that. Both are fixed, and a gate now stands where neither had one.

### Fixed — the tier table disagreed with itself

`agents/*.md` is a hand-written parallel copy of the tier each skill runs at. Nothing generated it from `skills/`, and no check compared the two, so they drifted: **23 of 66 skills carried a different model in `agents/` than in `skills/`** — `cook` said opus in one file and sonnet in the other, `verification` said sonnet and haiku, `skill-router` said opus and haiku. Which tier you actually got depended on which file the runtime happened to read.

`skills/*/SKILL.md` is now the single source of truth and every pair agrees. Where the two disagreed, the tier was decided by role rather than by picking a side — with one rule that overrode the old values in both files: **a gate never runs below sonnet.** `completion-gate`, `constraint-check`, `integrity-check`, `hallucination-guard`, and `verification` exist to catch an agent's unverified claims; running them cheaper than the agent they audit defeats the point.

### Fixed — tier routing on Opus 5

Model tiering only ever took effect when a skill was reached through a spawned subagent. On Opus 5, Claude Code's harness instructs the model not to spawn subagents unless the user asks for it — so every tier assignment silently became a no-op, and `cook` ran the whole pipeline at the session model.

`scout` and `docs-seeker` now declare `context: fork` + top-level `model: haiku`, which routes them through the Skill tool instead. Verified end-to-end on Opus 5: the run's per-model billing shows `claude-haiku-4-5` alongside `claude-opus-5`. Both are self-contained readers, so forking costs them no conversational context.

`cook` deliberately does **not** declare a model — an orchestrator inherits the session model. Choosing Opus for a session is a deliberate act; a skill silently downgrading it is a bug, not a saving.

### Added — a gate so this cannot drift again
- **`validateAgentSync`** compares every `skills/<name>/SKILL.md` tier against `agents/<name>.md` and fails on mismatch.
- **Model split check** — a SKILL.md carrying both a top-level and a `metadata` model must have them agree, since the two are read by different consumers (Claude Code vs the compiler).
- **Fork warning** — a top-level `model` without `context: fork` is inert on Claude Code and is now flagged as such.

### Tests
- 6 new tests (1,647 total): field parsing, fork detection, split detection, drift detection, and the real-skills integration check upgraded from a report into an assertion.

## [2.29.1] - 2026-07-24

"One-Command Update" — v2.29.0 documented the update flow; this release automates it. Docs-and-CLI patch, no skill or mesh changes.

### Added
- **`rune update`** — one-shot updater for an already-configured project: `git pull --ff-only` detected Pro/Business tier repos (env var → sibling dir, same detection as setup; absent tiers and non-git checkouts skip with a note, failed pulls abort loudly), re-run the managed setup rewrite in place non-interactively (reuses installed platforms/preset/tiers detected from the project's hook config), then verify with compiled-output doctor + hook drift and remind Codex users to re-trust `/hooks` when `.codex/hooks.json` changed. Flags: `--no-pull`, `--preset`, `--tier`, `--dry`.
- **README "Updating" sections** across Free/Pro/Business — the per-platform update paths (`claude plugin update rune`, idempotent `npx @rune-kit/rune@latest setup` re-run, `init --force`, doctor verification) were previously undocumented.

### Tests
- 23 new tests (1,638 total pass): update command detection, pull statuses, abort-on-failed-pull, preset/tier reuse, Codex re-trust reminder, dry-run.

## [2.29.0] - 2026-07-23

"Codex Native" — Codex stops being a compile target that happens to work and becomes a first-class runtime. The adapter now emits everything current Codex actually supports natively — skills, custom agents, lifecycle hooks, MCP config — instead of flattening Rune into rules files. Alongside it, the mesh validator was fixed at the root, which moved the canonical connection count from 209 to 248: edges that always existed, now counted in one authoritative direction.

### Added — Codex as a native runtime
- **`compiler/adapters/codex.js`** emits project-scoped agent TOML (`.codex/agents/rune-{heavy,standard,fast}.toml`), preserves Rune's delegation instructions through compilation, and compiles tier-aware (Free/Pro/Business stacks resolve exactly as they do on Claude Code).
- **`compiler/adapters/hooks/codex.js`** (new) — dedicated Codex hook adapter targeting `.codex/hooks.json`. All emitted hook definitions are **synchronous** — Codex silently skips async handlers, so the adapter never emits one.
- **`hooks/codex-hooks.json`** (new) — canonical Codex hook set consumed by `rune hooks install` on Codex projects.
- **`.codex-plugin/plugin.json`** (new) — Codex-optimized lifecycle hook manifest with matchers naming Codex tool names (`apply_patch`, `view_image`, …).
- Setup wizard (`compiler/commands/setup.js`) detects Codex projects and wires skills + agents + hooks + MCP in one pass.

### Fixed — mesh validator counts edges in one direction
- `Calls (outbound)` is now the single authoritative connection inventory; every outbound edge must be acknowledged by the target's `Called By`. Extra inbound declarations (conditional/runtime-discovered routes) no longer produce false reverse-edge failures. Canonical inventory: **66 skills · 248 connections · 45 signals** — same mesh, honest count.
- Doctor now gates against the stale claims directly: any `209 connections` / `205 connections` / 8-platform string in README, docs, or plugin manifests fails CI.

### Changed — doctor grows a cross-tier audit
- `version-sync-check.js` + `doctor.js` verify Business tier metadata (28 pack skills, 124 references, 12 scripts, 4 orchestrators), $149 pricing across landing/checkout, the 13-platform count, and JSON-schema validity of `docs/config-schema.json` + `docs/schemas/hooks-manifest.v1.json` (both new).
- Docs refresh across ARCHITECTURE / GETTING_STARTED / HOOKS / MULTI-PLATFORM / SKILLS / VISION / CLI guide / landing: 12 compiling adapters produce 72 tier-aware skills + 26 packs each; Claude Code remains native passthrough — 13 platforms total.

### Security
- All XLabs remote-MCP references now use `XLABS_MCP_TOKEN` env-var indirection; plaintext bearer values are forbidden and the non-test workspace scan is clean. (Operator action: rotate the previously exposed token.)

### Tests
- 1,615 tests pass (up from 1,598; 1 Windows symlink test skipped). New coverage: Codex hook adapter, setup wizard Codex path, tier-override resolution, doctor mesh gates.

## [2.28.0] - 2026-07-22

"Reasoner's Blind Spots" — completes the reasoning wave started in v2.27.0. Every addition here targets the same class of failure: a check that *feels* done because the model re-read its own work and agreed with itself. Advisory throughout — no new skills, no new HARD-GATEs except where a claim is asserted without the act behind it.

### Added — `problem-solver` v0.6.0: the reasoner's own biases
- **Model failure-mode table**, run alongside the existing bias check. The old table catalogs how *humans and organisations* misjudge (sunk cost, groupthink, planning fallacy) and says nothing about how the analysing model misjudges. The new one names seven: pattern-match satisfaction, template hijack, fluent≠true, prior-as-fact, frame adoption, completion pressure, surface blindness — each with what it *feels* like, because they are invisible from the inside precisely by feeling like competence.
- **Three tells**, promoted to the front: the answer arrived instantly with high confidence; the draft never used one of the problem's stated details; two or three attempts failed inside the same framing. Any tell means re-derive — never repeat a failed probe harder.
- Report gains a `🤖` line: which model failure mode was active in *this* analysis and what was done about it. "None apparent" is valid only with the tell that was checked.

### Added — `verification` v0.8.0: the Constraint Loop
- **Surface-constraint verification** for deliverables carrying a mechanically checkable constraint on their own form — banned or required characters, exact counts, positional patterns, strict formats, a diff that must not touch a listed path. Rune had no coverage for this class at all.
- Five steps: expand the constraint (and decide how to count) *before* drafting → draft away from the deliverable → verify with the strongest granted tool → repair and re-scan the **whole** artifact → ship byte-for-byte, because any post-verification rewording invalidates the check.
- New HARD-GATE: "the output satisfies the constraint" is verified only after the check ran against the exact delivered text. **Re-reading the output and judging that it complies is not verification** — a re-read always passes; models read their own output as tokens, not characters.

### Added — `design` v0.9.0: render blindness
- **Step 5.4** — a checklist item ticked from source is a prediction, not an observation, and the imagined render is always flattering. Overflow, wrapping, contrast failure, misalignment and collision have no textual signature. Table maps each visual claim to what actually settles it.
- Visual items in the Pre-Delivery Checklist are now marked **👁** — tick them from a render, or mark them ASSUMED. `browser-pilot` added as an outbound call: when a browser is granted it is the strongest check available and costs one call. Advisory, not a gate — an honest short checklist beats a complete one full of predictions labelled as observations.

### Notes
The 👁 convention and the ASSUMED marker both lean on `completion-gate` → `references/claim-discipline.md` (v2.27.0). This wave is where that vocabulary starts paying off across skills rather than living in one gate.

## [2.27.0] - 2026-07-22

"Calibrated Output" — Rune had exactly one opinion about response shape (`caveman`, optimising token count) and no rule for what a style is *not* allowed to compress. That gap had teeth: caveman's "hedging dies" list, auto-activated whenever context hits ORANGE/RED, deleted phrases like *"I'm assuming the migration ran"* — turning an unverified claim into one wearing observed grammar, at exactly the point in a session where the agent is most likely to be wrong. This wave adds the layer that resolves it, plus a second output mode that has somewhere to live now.

### Added — output-mode layer
- **`context-engine/references/output-modes.md`** (new, `context-engine` v1.3.0) — the registry, the shared activation contract (activate → persist → release, identical for every mode, no drift back mid-session), and a five-rule precedence list for when two active modes want opposite things. The general form: **shape is negotiable, substance is not.** Calibration > evidence > a skill's `## Output Format` > safety > actionability > economy.
- **`context-engine/references/actionable-mode.md`** (new) — second output mode, optimising distance-to-doing rather than token count: next action first, multi-step work numbered, position restated every turn, estimates in real units, one concrete next action at the end. Stacks with `caveman`; rule 5 resolves them. Not a persona — the right shape for anyone reading mid-incident, on a phone, or in a second language.

### Added — claim discipline
- **`completion-gate/references/claim-discipline.md`** (new, `completion-gate` v1.10.0) — types every load-bearing statement OBSERVED / DERIVED / PRIOR / ASSUMED, with the grammar each is allowed to wear. **Hallucination is an unverified claim wearing the grammar of an observation** — and the grammar is visible in the sentence, before any gate runs. The gate catches a false claim after the work; this stops it being written.
- **`completion-gate` Step 1a** — types claims before matching evidence, and adds a `DECLARED` verdict. A claim honestly delivered as assumed is now the *correct* output when the check was not run, recorded as an open item rather than scored as a lie. New HARD-GATE: **a hedge is not a defect** — failing one teaches the next agent to delete its hedges, which is the behaviour this gate exists to catch.

### Fixed
- **`caveman` no longer strips hedges that carry real uncertainty.** Filler hedges (`I think`, `basically`) still die; a hedge that marks an unverified claim stays, per precedence rule 1.
- **Fable 5 is no longer documented as API-only.** It is available on subscription plans; `docs/ARCHITECTURE.md`, `plan`, `session-bridge` and `adversary`'s oracle-mode table asserted otherwise as fact. The routing ceiling stays at `opus` — but now for the reason that actually holds (a tier hint pins a *subagent's* model, so a stronger starting model already plans richer and delegates down), not because a fourth tier would resolve to nothing.

## [2.26.2] - 2026-07-22

"Hook Output Contract" — the other half of the Codex wiring fix. v2.26.1 made the matchers fire; this makes the hooks actually succeed. Codex parses hook stdout as its `HookUniversalOutputWire` JSON and reports anything else as `hook: <Event> Failed`, discarding the output. Rune's hooks printed bare `[Rune: ...]` lines, so every hook that loaded on Codex ran, exited 0, and had its output thrown away — the failure was reported once per event, with no indication which hook or why.

### Fixed
- **Hooks emit the JSON envelope both runtimes accept.** `session-start` and `pre-compact`/`post-session-reflect`/`pre-tool-guard` now write `{"hookSpecificOutput":{"hookEventName":…,"additionalContext":…}}` (context events) or `{"systemMessage":…}` (everything else) instead of raw text. Claude Code documents and accepts both forms, so this is not a Codex branch — it is the correct output contract.
- **Multi-line hook output collapses into one envelope.** The envelope is a single JSON object, so a hook that prints across several branches buffers and emits once at exit — including on the `process.exit(2)` BLOCK paths, whose message would otherwise be lost.

### Added
- **`hooks/lib/hook-output.cjs`** — `outputBuffer()` / `captureConsole()`. Capture happens at the boundary rather than by rewriting each print site: the message logic is untouched, and no branch can silently reintroduce bare text.

### Verified
Against `codex-cli 0.145` on a live session: the same hook reports `SessionStart Failed` with text output and `SessionStart Completed` with the envelope. `secrets-scan` needed no change — it already wrote its BLOCK to stderr, which is not parsed as the contract.

### Tests
- 7 new tests: envelope validity (top-level keys checked against the field set Codex accepts — it rejects unknown fields), single-line output, `additionalContext` vs `systemMessage` per event, exit code 2 preserved through the BLOCK path, and silence staying silent. 1,577 tests pass.

## [2.26.1] - 2026-07-22

"Codex Wiring" — Rune's runtime hooks were silently inert on Codex CLI. `hooks/hooks.json` is loaded by both Claude Code and Codex (Codex reads `<plugin>/hooks/hooks.json` — the same path — and maps the event names), but every tool matcher named only Claude's tools. Codex has no `Read`, `Write`, `Edit` or `Bash` tool: it issues `shell_command`, `exec`, `apply_patch`, `view_image`, `spawn_agent`. So the privacy gate and the secret scanner matched nothing and never fired for Codex users.

### Fixed
- **Tool matchers now name both platforms' tools.** `pre-tool-guard` adds `apply_patch|view_image`, `secrets-scan` adds `shell_command`, `auto-format`/`typecheck` add `apply_patch`, `metrics-collector` adds `spawn_agent`, `quarantine` adds `web_search`. Plain alternation, so Claude behaviour is byte-for-byte unchanged.
- **`pre-tool-guard` understands Codex `apply_patch` payloads.** Codex has no Edit/Write tool — a file write arrives as raw patch text with no `file_path`, so even a matching hook had nothing to check. The guard now reads the target from the patch header (`*** Update File: <path>`), which is what makes it an actual gate on Codex rather than a no-op.

### Tests
- 11 new hook tests: every tool matcher is asserted against both its Claude and its Codex tool names, matchers are asserted look-around-free (Codex compiles them with the Rust `regex` crate, which rejects look-around outright), and `pre-tool-guard` is exercised end-to-end with real `apply_patch` payloads. 1,570 tests pass.

### Known limitation
Codex does not support `async` hooks yet — it skips them with a warning at startup. Rune's six background hooks (`intent-router`, `context-watch`, `auto-format`, `typecheck`, `metrics-collector`, `quarantine`) are therefore inactive on Codex regardless of their matchers. `async` is kept because Claude Code honours it and dropping it would make those hooks blocking on the primary platform; tracking upstream instead.

## [2.26.0] - 2026-07-18

"Motion Craft" — Rune's UI mesh gains a deep, canonical motion authority. Animation was the shallowest corner of the design mesh: `design` covered style/palette/type but only a thin timing table for motion. This wave grafts design-engineering motion expertise (MIT-sourced, rewritten in Rune's voice, no source branding) into three existing hubs — advisory-first, no new skills, no new HARD-GATEs.

### Added — MOTION-CRAFT.md motion authority
- **`skills/design/MOTION-CRAFT.md`** (new reference) — the canonical motion source all UI-generating skills cite: should-it-animate frequency gate (never animate keyboard/100+-per-day actions), easing decision tree + strong custom curves, per-element duration budgets (UI under 300ms; modals/drawers exempt to 500ms), physicality (never `scale(0)`, origin-aware popovers, press `scale(0.97)`), interruptibility (transitions vs keyframes, `@starting-style`), spring physics (damping/response, velocity handoff, momentum projection, rubber-banding), motion performance, reduced-motion + hover gating, and a reverse-lookup vocabulary glossary.
- **`design` v0.8.0** — Step 0 loads MOTION-CRAFT.md whenever a domain involves motion; a MOTION-CRAFT-wins precedence rule resolves conflicts with the baseline DESIGN-REFERENCE tables; new advisory motion-audit mode ("improve the animations" / "what could be animated here").
- **`review` v1.5.0** — new **Motion Craft Checks** section: advisory, fires only when a diff touches motion, MEDIUM default / HIGH for feel-breaking regressions (ease-in on UI, `scale(0)` entrances, animation on high-frequency actions, layout-property animation). References MOTION-CRAFT for exact remediation values; findings feed the existing Report/Fix-First triage.
- **`perf` v0.6.0** — new **Step 5.5 Motion Performance**: `MOTION_*` findings for non-GPU property animation, Framer Motion shorthand (not hardware-accelerated), CSS-variable-driven child transforms (recalc storm), `will-change` misuse, and keyframes on interruptible motion. WARN default, ranked in the Cost Impact Hierarchy.

### Fixed
- Cross-file motion inconsistencies surfaced during graft review: `DESIGN-REFERENCE.md` button-click easing corrected `ease-in` → `ease-out`; `--ease-out` token collision resolved (MOTION-CRAFT's punchy variant renamed `--ease-out-strong`); stale `review` `chain_metadata.version` synced to frontmatter.

### Mesh
- 66 skills, 208 connections, 45 signals (unchanged — enrichment only, no new skills/signals).

"Council" — a new L3 primitive for genuinely decorrelated multi-perspective gathering: detects installed AI CLIs, fans a question across distinct model families, degrades gracefully to subagents, and arbitrates inline with an honest `NO_DECORRELATION` stamp when independence can't be confirmed. Live-dogfooded same-day (real external dispatch via the `1devtool-agent` bridge), which caught and fixed a real gap in the min-decorrelation gate before shipping downstream consumers.

### Added — council L3 primitive
- **`council`** (L3, new) — DETECT → ALLOCATE → DISPATCH → DEGRADE → GATE → NORMALIZE → ARBITRATE pipeline. Voice Contract v2 (`.rune/council-voice-contract.md`): anchor-first claim matching with shared-evidence arbiter fallback (prose similarity never counts), `verified_by` self-certification rejection, perturbation + devil's-advocate framing slots, and a HARD-GATE that refuses "consensus" language when fewer than 2 distinct confirmed model families answered.
- Wired into **4 consumers**: `adversary` (Step 0.6, CRITICAL-tier plans — one-way-door decisions, auth/payment/crypto/user-data), `review` (Step 1.6, blast radius 50+ callers with HIGH severity), `brainstorm` (Step 3.75, Design-It-Twice candidate judgment), `problem-solver` (Step 6.5, high-stakes/irreversible conclusions). Every integration explicitly refuses to launder a `NO_DECORRELATION` run as independent confirmation.
- Incremental live-status writes to `.rune/council/run-*.json` (skeleton → per-voice `queued`/`running`/`complete`/`dropped` → final) — real infrastructure for a live reader, not just a post-hoc report.
- **Pro**: `council-cockpit` (separate repo, `rune-pro`) — read-only viewer + cost-aware allocation + history-informed family weighting + cross-run analytics, PRE-council advisory seam (Free never depends on Pro).

### Fixed — decorrelation-penalty gap (found via live dogfood)
- The min-decorrelation gate's correlated-agreement penalty was gated on matching/unknown `model_family`, so it structurally could not catch two "confirmed" CLIs secretly sharing a backend (BYOK/proxy/gateway override) — the exact scenario the gate exists to prevent. Now fires on near-verbatim text regardless of family label. Documented as an honestly UNCLOSED Sharp Edge: no mechanical way to verify a CLI's actual serving backend from user-space today.

### Mesh
- 66 skills, 208 connections, 45 signals (was 65 / 204 / 43).

## [2.24.0] - 2026-07-11

"Market Refresh" — model lineup and platform adapters brought in line with the mid-2026 landscape (Opus 4.8 / Sonnet 5 / Haiku 4.5, Codex GPT-5.6, Windsurf→Devin), plus a goal-first advisory layer.

### Changed — model lineup refreshed to current
- **Claude tiers** across the mesh → Opus 4.8 / Sonnet 5 / Haiku 4.5 (ARCHITECTURE, oracle-mode, session-bridge, mcp-builder, llm-architect, README).
- **Codex adapter** → GPT-5.6 `sol` / `terra` / `luna` (opus / sonnet / haiku), verified against codex-cli 0.144.1. Generated `AGENTS.md` now suggests a tier→`model_reasoning_effort` mapping (high / medium / low).
- **Fable 5** positioned as an API-only frontier **oracle** target (not a routing tier) — opus stays the routing ceiling, since Fable leaves subscription plans 2026-07-12.
- **Windsurf → Devin Desktop** rebrand documented; skill emission kept on `.windsurf/` (Devin reads it as a fallback), the full `.devin/` flip deferred until the fallback is dropped.

### Added — goal-first advisory
- `plan` and `ba` gained advisory guidance to leverage native goal/outcome commands (Claude Code `/goal`, Managed Agents Outcomes) while keeping the plan/requirements doc as the cross-session source of truth.

### Fixed
- CRLF line-ending lint errors in `compiler/adapters/hooks/claude.js`, `compiler/bin/rune.js`, `compiler/commands/hooks/presets.js`.

### Tests
- Adapters suite 91 → 92 (new codex AGENTS.md tier-mapping assertion). Full suite 1572 pass.

## [2.23.0] - 2026-07-04

"Native Skills" — seven platform adapters move to the Agent Skills open standard, so every platform's own loader discovers Rune skills natively (and lazily) instead of relying on context-file pointers or always-on rule dumps.

### Changed — adapters migrated to native Agent Skills directories

The ecosystem converged on the Agent Skills open standard (dir-per-skill `SKILL.md`, lazy-loaded by description). Seven adapters were emitting to locations their platforms no longer auto-discover — most visibly **codex**, whose `.codex/skills/` output was dropped from Codex's scan list entirely (skills only worked via the AGENTS.md pointer, causing the agent to "re-find" the path every session).

- **codex** — `.codex/skills/` → **`.agents/skills/`** (Codex scans `.agents/skills` from CWD up to repo root; `.codex/` is config-only now). AGENTS.md pointer updated.
- **cursor** — `.cursor/rules/*.mdc` (always-on rules) → **`.cursor/skills/rune-<n>/SKILL.md`** (Cursor 2.4+ Agent Skills, loaded on demand). No more `alwaysApply`/`globs` frontmatter; cross-refs now prose ("the rune-x skill") instead of `@rune-x.mdc`.
- **windsurf** — `.windsurf/rules/*.md` → **`.windsurf/skills/rune-<n>/SKILL.md`** (Cascade Skills, progressive disclosure).
- **copilot** — `.github/instructions/*.instructions.md` (`applyTo` always-on) → **`.github/skills/rune-<n>/SKILL.md`** (Copilot Agent Skills). `copilot-instructions.md` + AGENTS.md pointers updated.
- **gemini** — `gemini/skills/` staging + GEMINI.md **bundling all skills as always-on context** → **`.gemini/skills/rune-<n>/SKILL.md`** (Gemini CLI native skills, lazy-loaded) + slim GEMINI.md pointer.
- **qwen** — `qwen/skills/` + QWEN.md `@import` lines (all skills always-on) → **`.qwen/skills/rune-<n>/SKILL.md`** (Qwen Code native skills) + slim QWEN.md pointer.
- **qoder** — `.qoder/rules/` flat → **`.qoder/skills/rune-<n>/SKILL.md`** (docs.qoder.com/extensions/skills).
- **antigravity** — scripts now co-located inside the skill dir (`rune-<n>/scripts/`) matching the standard; dead `referencesDir` hook removed.
- Runtime hooks are **unchanged**: `.cursor/rules` / `.windsurf/rules` remain the correct always-on vehicle for hook context (`rune hooks install`).
- Big context win for Gemini/Qwen/Cursor/Copilot users: skills are now loaded on demand instead of all-at-once.
- Unchanged (verified against current docs): claude (native), opencode (`.opencode/skills/`), openclaw, aider (CONVENTIONS.md — no native skill loader), generic (`.ai/rules/` neutral fallback).

## [2.22.2] - 2026-07-04

### Fixed — `rune setup` installs tier skills where the plugin runtime looks

- **New `resolveSkillInstallRoot`**: tier skills (Pro/Business) now install into the Claude Code **plugin cache** (`~/.claude/plugins/cache/rune-kit/rune/<newest>/skills/`) when it exists, falling back to the executing package root otherwise. Previously `installTierSkills` targeted the running rune.js's own root — `npx @rune-kit/rune setup` copied Pro skills into npx's ephemeral cache (invisible to the plugin runtime → `rune:autopilot` returned "Unknown skill" again), and running setup from a source checkout copied paid-tier skills INTO the MIT git tree. Found while updating this dev machine. +3 tests (setup: 28).

## [2.22.1] - 2026-07-03

### Fixed — tier-hook loader accepts lifecycle events

- `VALID_EVENTS` in the tier manifest validator now includes **`PreCompact`** and **`SessionStart`** (both real Claude Code hook events, matcher-optional). Pro hooks v1.2.0 wires `context-reset` on both — Free was rejecting the whole Pro manifest (`entries[3]: 'event' must be one of …`), so `rune hooks install --tier pro` and `doctor --hooks` failed to load Pro's hook set. +1 test (44 tier tests).

## [2.22.0] - 2026-07-03

"Convergence, Dogfooded" — the v2.21.0 gates were run against a live fixture by fresh executor agents (no author context); 16 executor-reported ambiguities became spec fixes, and the dogfood fixture became the seed of a permanent skill-behavior eval harness.

### Added — Skill behavior evals (`npm run eval`)

- **`evals/` + `scripts/run-evals.js`** — behavioral eval runner: each case copies a fixture repo to a temp dir, runs a FRESH headless agent whose only instruction source is the skill's SKILL.md, and asserts transcript markers + file-mutation contracts (`fileUntouched` for append-only/no-write guarantees). Not part of `npm run ci` (each case = a full agent run); run after any edit to an evaled skill.
- **2 seed cases** (the actual dogfood fixture, verbatim): `converge/dead-button` (P1 submit → absent route, plan claims done, declared-debt icon, unrequested button, navigation-anchor bait) and `converge/clean-pass` (fully wired — must emit clean and write nothing).
- Dogfood round-1 results: both verification Level 3.5 and converge caught the dead button with file:line evidence, zero false positives on navigation anchors, `addEventListener` bindings recognized, dedup collapsed 7 intent keys into 1 CV task.

### Fixed — converge v0.2.0 (dogfood findings)

- **`deferred-debt` class**: Unwired Elements with an EXTERNAL wiring owner (asset pass, future feature) are reported but get no CV task and never block `convergence.clean` — previously a decorative placeholder could force a round-cap escalation. Owner inside this feature's plan → still `missing`.
- **Report gains 3 sections**: `Unrequested` (surfaced, never CV tasks — explicit now), `Deferred (declared debt)`, and `Plan Claims vs Reality` (tasks marked `[x]` whose artifact is absent — the lie surfaced first-class).
- US-n verdicts are DERIVED (worst of ACs); task IDs + quickstart are evidence, not verdict keys; `convergence.gaps` payload adds `cv_tasks` (deduped work-item count) so consumers don't misread per-key inflation.
- cook v2.6.1: closes stale CV tasks as `(resolved — superseded)` when converge reports clean — append-only means only cook may touch them.

### Fixed — verification v0.7.0 (dogfood findings)

- FAIL precedence: a 3-Level/3.5 FAIL dominates — Overall=FAIL even when command checks were validly skipped.
- Entry-point exemption covers server entrypoints (package.json `main`/`start`/`bin`) and statically-served root pages; config/manifest files get explicit L2/L3 rules.
- Level 3.5 element list includes action-style anchors (`href="#"`, `javascript:`) with pure-navigation exemption; reverse check is per-ROUTE, not per-file.

### Changed — Pro `autopilot` v1.6.0

- Phase 6.5 CONVERGE explicitly NOT skipped in autonomous mode — that's exactly where dead buttons hide. Converge severity maps into autopilot's stricter thresholds (P1 partial = BLOCK); unconverged P1 gap after round cap = BLOCKED, never committed.

### Ops

- `npm run ci` now includes `version-sync-check.js` — full parity with the CI publish gate (a local-CI-passes/publish-fails gap caused a re-tag during the v2.21.0 release).

## [2.21.0] - 2026-07-03

"Convergence" — kill the dead-button failure mode: a spec↔code gap scan (`converge`, the 65th skill) plus a traceability chain from spec IDs to contracts to coverage gates, so "UI renders but the backend never existed" can no longer pass the pipeline.

### Added — `converge` skill (L3, the dead-button detector)

- **What it does.** Post-implementation, re-reads spec/plan/contracts as the SOLE source of intent, scans the ACTUAL codebase (present state, not the diff), and classifies every intent key: `implemented` / `missing` / `partial` / `contradicts` / `unrequested`. Dead-interaction trace walks element → handler → service → route → entity; the first broken link is a `partial` gap keyed to the story's AC. APPEND-ONLY remediation: `CV-<round>.<seq>` tasks with intent keys; zero gaps = zero writes + `convergence.clean`. Refuses to run without a spec (`NO_SPEC` — "converge without a spec is vibes").
- **cook v2.6.0 — Phase 6.5 CONVERGE.** After VERIFY, before COMMIT, for feature chains with `requirements.md`. Gaps → execute CV tasks → re-verify → re-converge, max 2 rounds then Structured Escalation. Unrequested-only gaps surface in the Cook Report without triggering the loop. HARD-GATE: a P1 CRITICAL convergence gap is never committed as "done". Quickstart execution wired into Phase 6 VERIFY.
- **Fixtures.** `references/eval-fixtures.md` — 7 behavioral fixtures (dead button, clean pass, contradicted decision, scope creep, placeholder honesty, NO_SPEC refusal, round-2 escalation).

### Added — Traceability backbone (`ba` v1.2.0, `plan` v1.7.0)

- **`ba` v1.2.0.** User stories carry `[P1|P2|P3]` priority + per-story **Independent Test** (one concrete action proving the story end-to-end); new Step 5.5 **Key Entities** (mandatory for data-touching features); `tasks.md` artifact restructured from layer-grouped to **story-grouped vertical slices** (Data → Logic → Endpoint → UI → Test inside each `US-n` section) — layer-grouped backbones were inviting "finish the UI layer and stop". AC rule: a THEN that stops at widget state for a data-touching story is incomplete.
- **`plan` v1.7.0.** New Step 3.7 **Boundary Artifacts** — features crossing a UI↔data boundary emit `data-model.md` + `contracts/` (each contract names its `Serves:` story and `Consumers:`) + `quickstart.md` (executable per-story validation) BEFORE phase files; tasks derive from contracts. New Step 5.7 **Coverage Gate** — every `FR-n`/`US-n` maps to task IDs (`P<phase>-T<seq>` scheme); a P1 story with zero coverage means the plan cannot be presented. Ordering law: UI is structurally LAST within each slice. Phase file cap unified at 200 lines.

### Added — Deep wiring gates (work even WITHOUT a spec)

- **`verification` v0.6.0.** Level 2 stub table catches dead handlers (`onClick={() => {}}`, `href="#"` action links, `preventDefault()`-only submits). New **Level 3.5 INTERACTION WIRED**: framework-aware (React/Svelte/Vue/plain-HTML syntax; prop-origin handlers and navigation handlers PASS) trace of every interactive element in the diff's UI files — handler bound → resolves → target route/service exists; reverse check: new routes need ≥1 caller. Diff-scoped: legacy dead UI warns, new work fails. Emits `integration.verified` on UI+data diffs that pass.
- **`completion-gate` v1.9.0.** Step 4.5 Integration Check is now MANDATORY (not "optional for single-phase") when the diff touches UI+data files, the spec has Key Entities, or the task contains interaction keywords — with mechanical trigger definitions. Uncalled routes: WARN → **BLOCK** when the route was created in this task and a story references it; deferral requires a NAMED future-phase task.
- **`preflight` v1.2.0.** Step 4 cross-layer pairing: a new interactive component whose handler chain reaches no real endpoint (and isn't explicitly scoped UI-only) = BLOCK. Step 4.5 dead-interactive check = BLOCK. Step 6 verdict aggregation updated so these BLOCKs survive to the final verdict.
- **`design` v0.7.0.** Placeholder Ownership: every inert/placeholder element ships with a row in `.rune/ui-spec.md` `## Unwired Elements` (element, location, why, wiring owner) — the line between declared debt (preflight skips, verification reports INFO) and accidental dead UI (converge counts as `missing`). New Placeholder-Ownership mesh gate + Constraint 14.

### Added — Test + deploy layer

- **`test` v1.4.0.** Spec→Test Traceability keys on `US-n/AC-n.m`/`FR-n` and is mandatory when `requirements.md` exists ("no plan file" is no longer a skip); **cross-boundary minimum**: every UI↔data story needs ≥1 L2 integration test with the real route wired — mocking the entire chain doesn't count; contract tests written BEFORE endpoint implementation when `contracts/` exist; advisory browser-pilot click-through of each story's Independent Test.
- **`deploy` v0.8.0.** Advisory wiring-evidence check: feature deploys touching UI+data with neither `integration.verified` nor `convergence.clean` → explicit WARN + user confirmation (hotfix chain exempt).
- **Signals.** +3: `convergence.gaps` (converge → cook), `convergence.clean` (converge → cook, deploy), `integration.verified` (verification → deploy). Mesh: 65 skills, 204 connections, 43 signals (55 edges).

## [2.20.0] - 2026-07-02

"Spec Discipline" — close the plan-without-spec gap so a `brainstorm → plan → cook` chain can no longer skip `ba`; ship the `ba` EARS functional-requirements layer and `adversary` reasoning-mode catalog; key context hooks by `session_id`.

### Fixed — Spec no longer dropped on `brainstorm → plan → cook`

- **Root cause.** A `brainstorm → plan → cook` chain silently skipped `ba` (the spec/requirements step). `brainstorm` Step 5 handed the chosen approach straight to `plan`; `plan` reads `requirements.md` only if it already exists (it never invokes `ba`); then `cook` Phase 0's resume-gate saw the `.rune/plan-*.md` file and jumped to Phase 4 — so `ba` never ran. Result: a plan with no spec behind it (no EARS `FR-n`, no user stories, no acceptance criteria) — the "plan without spec" vibe-coding gap.
- **Fix (two gates).** `brainstorm` Step 5 now runs a **spec-presence gate** — a standalone brainstorm that picks a new-feature approach with no `requirements.md` routes to `ba` FIRST (loop-guard: skipped when `ba`/`cook` is the caller). `cook` Phase 0 adds **Step 0.55 Spec-Backfill Gate** (HARD-GATE): a feature/greenfield resume that finds a plan but no `requirements.md` invokes `ba` to backfill, reconciles the plan, THEN resumes — the hard stop that closes every bypass path, not just brainstorm's. Registered the `brainstorm ↔ ba` reciprocal connection (mesh 203 → 204 connections).
- **Tests.** 1,559 pass; `doctor` mesh healthy (64 skills / 204 connections / 40 signals). Doc stats swept 203 → 204 (README, landing, guides, VISION, branding, CLAUDE.md).

### Fixed — Context hooks key temp files by session_id (no more false "100% compact")

- **Root cause.** The context pressure hooks keyed their temp files by `base64url(process.cwd())`. The statusline (Pro `rune-pulse`) and the PreToolUse / UserPromptSubmit hooks could run with different working directories, so the hooks never found the statusline's real-percentage pulse file. They fell back to a tool-call counter that **never reset across sessions/projects**, and the 1M-window scaling was defeated (the unreadable pulse couldn't supply `size`) — pinning the estimate at "100% URGENT, run /compact" while the real context was a fraction of that.
- **Fix.** New `hooks/lib/context-key.cjs` keys all context state files by the Claude Code `session_id` (passed on stdin to the statusline AND every hook, identical within a session, unique per session). `context-watch` + `metrics-collector` now derive their files from `session_id`; counters reset automatically per session, so `session-start` no longer needs to pre-reset them. Falls back to a cwd hash only when `session_id` is absent. (Pro `rune-pulse` / `context-sense` / `context-inject` get the same fix in the Pro repo.)
- **Tests.** `scripts/__tests__/hooks.test.js` — metrics attribution now exercises the session-keyed path + a no-cross-session-bleed guard. 1,559 pass.

### Added — Skill enrichments (advisory, no mesh change)

- **`ba` v1.1.0 — EARS functional-requirements layer.** New Step 4.5 writes atomic, testable functional requirements in EARS format (Easy Approach to Requirements Syntax) — the `FR-n` layer between user stories (WHY) and acceptance criteria (HOW). New `references/ears-format.md`; AC↔FR traceability + Logic Consistency check `1b`; `## Functional Requirements` in the requirements.md artifact. Skipped for Bug Fix/Refactor. Format recommendation, not a gate.
- **`adversary` v0.4.0 — reasoning-mode catalog + steelman-first.** New Step 0.5 steelmans the plan's thesis before challenging it and selects a reasoning lens (Red Team / Pre-mortem / Evidence Audit / Dialectic / Socratic) per dimension — the 5 lenses (HOW to attack) compose with the existing 5 dimensions (WHAT to attack). New `references/reasoning-modes.md` with signal→mode selection; lens auto-selected (no interactive picker). No new HARD-GATE.

## [2.19.0] - 2026-06-20

"Comprehension" — the flagship human-visible artifact. `rune dashboard` renders a self-contained HTML "Codebase Briefing + Governance Scorecard": a single file a buyer can open in a meeting with no server, no CDN, no telemetry, nothing leaving the machine. The headline is the governance/value **verdict** (not a code graph — the buyer's codebase graph lives in the Understand tab). Tier-aware: Free sees the verdict + measure; Pro adds a "My Lens" cost/ROI persona; Business unlocks the full Governance Scorecard + compliance coverage. Built entirely on existing generators (onboard / autopsy / analytics / mesh) — original work, no external dependency.

### Added — `rune dashboard` comprehension dashboard

- **New `rune dashboard` CLI verb + `compiler/comprehension.js`** — emits one self-contained HTML document (Signal Teal palette, Verdict hero, 5-tab IA: Verdict → Govern / Measure / Understand / Improve). No external requests of any kind; XSS-hardened (data embedded as JSON with `</`→`<\/`, U+2028/U+2029 line-terminator escaping, every dynamic string escaped).
- **Verdict hero** — plain-language governance/value verdict with a 0-100 score (count-up animation) and an honest empty-state (renders `—` when there is no session data or no real basis, never a fabricated number).
- **Govern tab (Business)** — gate-outcome ledger with BLOCK capture, compliance coverage by pack, decision-provenance scaffold, and persona-scoped report profiles. Free/Pro see an honest upsell that *describes* the feature's value — never fake data.
- **Measure tab** — KPI row, model distribution, skill-ROI (active vs dormant of all installed skills), skill heatmap, session timeline, and skill-chain frequency. `BLOAT_THRESHOLD`-based workflow-bloat detection.
- **Understand tab** — the *buyer's* codebase graph (from onboard/autopsy), with node-type + edge-category filters, a domain view with flow steps, a guided tour, a node inspector, and export to PNG / SVG / JSON. The canvas is keyboard-accessible (tabindex, arrow-key navigation, sr-only node list).
- **Improve tab** — data-driven finding cards (blocks caught, repeated chains with count ≥ 3, workflow bloat) with an honest empty state when session data is thin — no boilerplate masquerading as findings.
- **Tier gating** — `hasPro` / `hasBusiness` embedded in the data blob; the Pro "My Lens" persona (keyboard-operable, `aria-pressed`) is gated to `hasPro`, the full Govern scorecard to `hasBusiness`. Default (empty) data resolves to Free.

### Fixed — Session metrics attribution (dashboard data foundation)

- **`metrics-collector` now captures Task/Agent subagents.** Matcher widened from `Skill` to `Skill|Task|Agent` (`hooks/hooks.json`) and the hook reads `tool_input.subagent_type` (rune:* only) in addition to `tool_input.skill`. Previously skills run as subagents (the dominant path in Rune) were never recorded, leaving `skills_used[]` empty in `sessions.jsonl`. Generic agents (general-purpose, Explore, …) are excluded.
- **`context-watch` now counts ALL tool calls.** Matcher widened from `Edit|Write` to `.*` so `tool_calls` / `tool_distribution` reflect real activity, and the warning thresholds were aligned to the context-engine model (ORANGE ~80, RED ~120). The fabricated ">85%" claim in the RED message was removed (tool count is directional, not a context percentage).
- **⚠ Metric scale change:** because `context-watch` previously counted only Edit/Write, `tool_calls` values in `sessions.jsonl` rows written BEFORE this change are Edit/Write-scaled and roughly 2-3x lower than rows written after. Analytics/dashboard trend lines will show a one-time discontinuity at the cutover; old rows are not migrated.

### Added — Dashboard data contracts

- `compiler/schemas/comprehension.schema.json` + `compiler/schemas/governance.schema.json` — JSON Schema contracts for the upcoming dashboard.
- `compiler/governance-collector.js` — assembles `.rune/governance.json` (gates/signals/compliance) best-effort; documents 6 capture gaps (gate outcomes, per-fire timestamps, signal runtime counts, compliance verification, decision provenance, fired=invocation-not-outcome). `onboard`/`autopsy` now also emit `.rune/comprehension.json`.

### Changed — comprehension.js split

- **`compiler/comprehension.js` split (3584 → 1255 lines).** The 2.3k-line embedded browser application was extracted to a new `compiler/comprehension-client.js` as a `CLIENT_SCRIPT` template-literal asset; the generator interpolates it after the embedded data line. Output is byte-identical (golden-hash verified across empty / sample / Business / Pro / XSS fixtures). No behavior change.

### Verification

- 1,558 tests pass — the dashboard suite covers XSS / script-injection, self-containment (no http(s):// / `<link>` / `@import`), tier gating, NaN guards, all five tab panels, and the client-script split. Biome clean, doctor healthy, mesh 64 skills / 203 connections / 40 signals.

## [2.18.1] - 2026-05-17

Fix: `rune setup --tier pro|business` now also installs the tier's `skills/` directories into the Free plugin's `skills/` folder — previously only hooks were wired, which left paid-tier skills invisible to the Claude Code runtime (`rune:autopilot` returned `Unknown skill: rune:autopilot`).

### Fixed — Tier skill installation

- **New `installTierSkills` function** in `compiler/commands/setup.js`. Called by `runSetup` after `installHooks` succeeds. For each requested tier, resolves the manifest via existing `resolveTier`, derives the tier root from `manifest.source` (must be absolute — explicit guard), and copies every subdirectory under `<tierRoot>/skills/` into `<runeRoot>/skills/`. Idempotent: existing target directories are SKIPPED (protects Free skills from same-named-Pro-skill clobber AND protects user edits of previously-installed Pro skills from being stomped on re-run).
- **Security hardening built into the copy loop**:
  - Path-traversal guard rejects skill directory names containing `/`, `\\`, `..`, or `.` (covers `entry.name` adversarial cases not caught by `assertSafeTierName` in `tiers.js`, which only validates tier names).
  - Symlink rejection — `entry.isSymbolicLink()` short-circuits with `rejected: symlink (would escape sandbox)` BEFORE `cp` runs. POSIX `cp` would otherwise recreate symlinks at `dst`, letting the runtime follow them outside `runeRoot/skills/` at read time.
  - `cp({ recursive: true, dereference: true })` — belt-and-suspenders alongside the symlink-entry reject. Catches nested symlinks one level deep inside a legitimate skill dir.
  - Partial-copy cleanup — `cp` is wrapped in try/catch; on failure, `rm(dst, { recursive: true, force: true })` removes the half-written directory so the next run isn't silently locked-out by `existsSync(dst)`.
- **Version-drift detection**: when target already exists, `readSkillVersion` parses `metadata.version` from both source and installed `SKILL.md` (minimal regex scoped under `metadata:` block — no YAML dependency, immune to multiline description false positives). Skip messages distinguish `already present (v1.0.0)` from `stale: installed v1.0.0, source has v1.5.0 — delete target dir to upgrade`.
- **`formatSetupResult` partitions skipped entries**: benign skips (`N already present`) vs security rejections (`M rejected`) reported in separate counts. Each rejection surfaces a `⚠ <skill>: <reason>` line so operators can audit a compromised tier repo.

### Honesty Constraints

- The fix lands tier skills into `<runeRoot>/skills/` at `rune setup --tier <tier>` time. If a user upgrades the Pro repo (new skill added at `Pro/skills/<new>/SKILL.md`) WITHOUT re-running `rune setup`, the new skill won't appear in the plugin cache. Re-run after pulling tier updates.
- Existing skills are SKIPPED — no automatic upgrade. Version-drift detection only WARNS via the skip message; user must manually delete the target skill directory and re-run setup to apply an upgraded Pro skill. This is intentional (protects user edits) but may surprise users expecting auto-upgrade. A `--force-skills` flag is deferred to a future release.
- When `runeRoot` resolves to the Free source repo itself (e.g. `node compiler/bin/rune.js setup` run inline from `D:/Project/Rune/Free/`), Pro skills get copied INTO `Free/skills/`. The maintainer would notice on `git status`. Production `npx @rune-kit/rune setup` resolves `runeRoot` to the plugin cache, not the source — pollution only happens in dev-mode direct invocation.

### Verification

- 26 setup-suite tests: 25 pass, 1 skipped on Windows (symlink test needs admin/dev-mode). All-platform suite at `npm test` 1444 total (1 pre-existing flaky perf test in `detect-invariants.test.js`, 5294ms > 5000ms threshold under load, passes 542ms in isolation — unrelated to this fix).
- Paired with Pro autopilot v1.5.0 (`Pro/CHANGELOG.md` entry `[autopilot-v1.5.0]`) — autopilot SKILL.md Step 0 LOAD now reads user message context for plan path, closing the "args not picked up" symptom users saw before this fix.

---

## [2.18.0] - 2026-05-15

Cross-platform reach + discipline tightening — adopted a curated subset of patterns from `nexu-io/html-anything` (Apache-2.0). Five new compiler adapters (gemini / copilot / aider / qoder / qwen) lift platform coverage from 8 → 13. Anti-AI-slop discipline tightened in `design` (vague directives become measurable) and `skill-forge` (literal-example convention for output-format skills). Sentinel-env's binary detection learned about Bun / Cargo / Deno / Volta / asdf / proto. CONTRIBUTING got an explicit non-goals section.

### Added — Compiler Adapters (13 total)

- **`gemini`** — bundled `GEMINI.md` at project root with all 64 skills + 14 packs concatenated under `## rune-<name>` H2 sections. Per-skill files staged at `gemini/skills/` for forward-compat if Gemini CLI adds `@import` support. Model map: opus→gemini-2.5-pro, sonnet→gemini-2.5-flash, haiku→gemini-2.0-flash-lite.
- **`copilot`** — per-skill `.github/instructions/rune-<name>.instructions.md` with documented `applyTo: "**"` YAML frontmatter (description + tier-hint moved to body — only `applyTo` is a documented Copilot frontmatter key). Plus `.github/copilot-instructions.md` index + `AGENTS.md`.
- **`aider`** — per-skill `aider/rules/rune-<name>.md` plus auto-generated `.aider.conf.yml` with `read:` array listing every rule file. Aider auto-loads them per session. Plus `CONVENTIONS.md` summary.
- **`qoder`** — per-skill `.qoder/rules/rune-<name>.md` with YAML frontmatter (model: tier:heavy/mid/light) + `AGENTS.md` (open AGENTS.md standard).
- **`qwen`** — per-skill `qwen/skills/rune-<name>.md` plus root `QWEN.md` with `@qwen/skills/...` import lines (Qwen Code's hierarchical loader). Model map: opus→qwen3-coder-plus, sonnet→qwen3-coder, haiku→qwen3-coder-flash.

### Added — Compiler Architecture

- **`adapter.generateExtraFiles({ parsedSkills, stats, runeRoot, outputRoot, outputDir }) → Array<{path, content}>`** — generic emitter hook for adapters that need to emit additional context / index / bundle files alongside per-skill files. Replaces ad-hoc `if (adapter.name === 'codex')` special-casing. Path-traversal-safe (rejects absolute paths, asserts containment within `outputRoot`), receives a frozen `stats` snapshot for deterministic reads.
- **codex AGENTS.md migrated to `generateExtraFiles`** — retired the emitter's hardcoded codex special-case. Codex still emits the same AGENTS.md, now via the generic hook. Adapter logic is fully self-contained.

### Added — Discipline Tightening

- **`design` v0.6.0** — three new universal anti-AI rules under Step 2.9: **Rule 4 Measurable Constraints** (vague vs measurable rejection table — "use modern typography" → "Inter 96/64/40/24/16 px on an 8 px grid"), **Rule 5 No-Pure-No-Lorem** (no `#000` / `#fff` defaults, no lorem ipsum, no `outline:none` without `:focus-visible`), **Rule 6 CJK-First Font Stack** (multi-language products list CJK-capable family first). Constraints #11-13, two new Mesh Gates, four new Sharp Edges. Pre-Delivery Checklist expanded.
- **`skill-forge` v1.9.0** — new **Phase 6.25 EXAMPLES** convention. Output-format skills (design, asset-creator, slides, marketing, video-creator, doc-processor) SHOULD ship `examples/<scenario>.html` (or domain-equivalent) so the agent has a literal copy target. Soft recommendation, not HARD-GATE — per Rune's no-discipline-heavy-grafts policy.
- **`sentinel-env` v0.4.0** — Tier 8 binary detection learned modern PATH locations: Unix `~/.bun/bin`, `~/.cargo/bin`, `~/.deno/bin`, `~/.volta/bin`, `~/.asdf/shims`, `~/.proto/bin`, `/usr/local/bin`. Windows `%USERPROFILE%\.bun\bin`, `%USERPROFILE%\.cargo\bin`, `%USERPROFILE%\.deno\bin`. Catches Bun / Cargo / Deno / Volta / asdf / proto users that the prior 8-tier list missed.

### Added — Tests + Docs

- **62 new tests** — adapter contract per platform (5 adapters × shape + extra-files), model mapping per platform, codex `generateExtraFiles` migration, and a path-traversal guard test that exercises every adapter's hook for absolute-path returns. 1,435 tests pass (was 1,376).
- **`docs/ARCHITECTURE.md`** — new "Cross-Platform Adapter Coverage" table documenting all 13 adapters, their output paths, frontmatter format, extra files, and source documentation links. Cross-Provider Model Mapping table extended with the 5 new adapters.
- **`README.md` + `CLAUDE.md`** — platform list updated to 13.
- **`CONTRIBUTING.md`** — new "What We Don't Accept" section with 8 explicit non-goals (no skills without measurable Done-When, no L0/L1 without ADR, no vague constraints, no `--no-verify` bypasses, no XLabs coupling, no discipline-heavy grafts, no source attribution lines, no missing examples for output-format skills).

### Source

- Pattern adapted from [`nexu-io/html-anything`](https://github.com/nexu-io/html-anything) (Apache-2.0). Rune adapts the file-convention philosophy and discipline patterns; `html-anything`'s CLI invocation / SSE rendering / WeChat export pipelines are out of Rune's scope.

## [2.17.1] - 2026-05-06

UX patch — `rune setup` interactive wizard replaces the multi-step `cd <project> && export RUNE_PRO_ROOT && rune hooks install --preset gentle --tier pro` workflow with one command. Source: bro flagged the v2.17.0 install flow as "rắc rối" (complicated) and asked for "one-click chọn scope > finish" UX.

### Added

- **`rune setup`** (new top-level command) — interactive wizard. Auto-detects Pro/Business tiers across 3 paths in priority order: env var → monorepo sibling → well-known paths (`D:/Project/Rune/Pro`, `~/rune-pro`, `~/Project/Rune/Pro`). Asks 3 questions: scope (current/global) → tiers (free/pro/business) → preset (gentle/strict). Non-interactive mode via `--here` / `--global` / `--tier` / `--preset` / `--dry` flags for CI / scripting.
- **`rune hooks install --global`** — new flag. Writes Rune-managed entries to `~/.claude/settings.json` (every Claude Code session, regardless of project) instead of the default per-project `<cwd>/.claude/settings.json`. Implementation passes `os.homedir()` as projectRoot to existing claude adapter — no new emission infrastructure. Forces `--platform claude` (cursor/windsurf/antigravity rule files are inherently per-project).
- **`compiler/commands/setup.js`** — exports `runSetup()`, `detectTiers()`, `formatSetupResult()`, `WELL_KNOWN_TIER_PATHS`. `detectTiers()` accepts `{ wellKnownPaths }` opt for test isolation (so the maintainer's `D:/Project/Rune/Pro` doesn't pollute test runs on the same machine).
- **9 new tests** in `compiler/__tests__/setup.test.js` — detectTiers (env var precedence, sibling, business), runSetup (--here, --tier, --dry), formatSetupResult (current/global scope rendering).

### Documentation

- **`README.md`** — new "One-Command Setup (recommended)" section above existing Install/Quick Start. Sample wizard transcript inline. Non-interactive mode examples for CI.
- **`docs/HOOKS.md`** — major restructure. New "Quick start (recommended)" → `rune setup`. Existing flag docs moved to "Manual flags" section. New `rune setup` section with full transcript example, scope comparison table, tier auto-detection priority, non-interactive mode flags.
- **`docs/index.html`** — Install card "Claude Code" updated with 3-step flow (marketplace → install → setup). Wizard mention in subtitle.
- **`CLAUDE.md`** — Commands list now leads with `rune setup`. Mandatory Skill Routing table adds row: "set up rune / install hooks / wire hooks / configure rune / first-time setup" → tell user to run `npx @rune-kit/rune setup`.

### Why the wizard, not just a sleeker flag combo

Bro's v2.17.0 install pain points (paraphrased): "rắc rối" (complicated) — multiple flags to remember, env var to set, must `cd` per project. The wizard collapses 4 decision points (scope / tier / preset / platform) into 3 prompts with sensible defaults + auto-detection. Operators new to Rune get a working setup in 30 seconds without reading docs first; CI scripts get the same flags they had before plus `--here` / `--global` toggle for scope.

Anti-paywall placement: lives in **Free** repo, NOT Pro/Business. Tier-agnostic infrastructure UX shouldn't be paywalled — even free-only users need scope/preset picker. Auto-detect logic lives where tier resolution code already lives (`compiler/commands/hooks/tiers.js`).

### Tests

- **1376 / 1376 pass** (was 1367 — added 9 setup-wizard tests).
- `node compiler/bin/rune.js doctor`: 64 skills, 203 connections, 40 signals, mesh healthy.
- `node compiler/bin/rune.js doctor --hooks`: clean.

---

## [2.17.0] - 2026-05-06

"Quarantine + Hook Drift Reporter" — graft pass from `criznguyen/skills-pack` (operator-owned, Apache 2.0). Adds two diagnostic-focused additions: (1) a Rune-native L3 prompt-injection advisory hook for untrusted external content (MCP user-content, WebFetch, upload Reads), and (2) a hook-drift reporter that compares actual `.claude/settings.json` Rune-managed entries against canonical `buildPreset()` output. Both deliberately scoped as advisories / reporters — neither blocks workflow. One new free skill (63 → 64), 2 new mesh signals, 1 new doctor flag (`--hooks`). Pro pack ships autopilot v1.4.0 split-counter circuit breaker (auto-engages in autopilot mode only — silent in interactive cook).

### Added

- **`quarantine` (L3, new) v0.1.0** — PostToolUse advisory on `mcp__.*|WebFetch|Read` of `**/uploads/**`. Emits `[QUARANTINE-NOTICE: tool_name=… untrusted_surface=true source=…]` into next-turn `hookSpecificOutput.additionalContext`. Default trusted-MCP allowlist (linear, github, jira, atlassian, claude_ai_Google_Drive, neural-memory) skips advisory; operator extends at `~/.claude/quarantine.d/trusted-mcp-allowlist.txt` (read fresh every call — no daemon restart). Per-session disable via `QUARANTINE_DISABLE=1`. Telemetry: 1 JSONL line per matched call to `~/.claude/telemetry.jsonl` — privacy invariant logs only `tool_name + decision + source + session_id` (NEVER tool_input or tool_response body). Hard self-timeout 5000 ms; advisory mode never blocks tool dispatch (always exit 0). Two reference docs: `trusted-mcp-allowlist.md` (default trusted list + customization rules), `quarantine-discipline.md` (`<UNTRUSTED>` author-time pedagogy + layered defense pattern + honest framing of advisory-only nature).
- **`Free/hooks/quarantine/index.cjs`** — Node hook implementation. Reads stdin event JSON, applies tool/path matcher logic (mcp__ namespace check, WebFetch always, Read only for `**/uploads/**` segment match), emits PostToolUse `additionalContext`, appends telemetry. No LLM spawn (independence-of-reviewer principle — hook scans data destined for the LLM, calling LLM from hook collapses audit chain).
- **2 new mesh signals** — `quarantine.notice.emitted` (quarantine → sentinel, integrity-check), `external.content.received` (runtime hook → quarantine, registered in `EXTERNAL_TRIGGER_SIGNALS` whitelist as the entry-point fired by Claude Code's PostToolUse, not by an in-mesh skill).
- **`HOOK_CONSTRAINTS` quarantine entry** — `compiler/transforms/hooks.js` adds inline MUST instruction for non-Claude platforms (cursor / windsurf / antigravity / codex / opencode / generic) attached to skills that use `Read` or `WebFetch` — gives cross-platform fidelity since those platforms have no PostToolUse equivalent.

### Changed

- **`presets.js`** — `WIRED_SKILLS` extended (4 → 5) to include `quarantine`. `buildPreset()` adds PostToolUse block on matcher `mcp__.*|WebFetch|Read` calling `npx @rune-kit/rune hook-dispatch quarantine`. `rune hooks install --preset gentle|strict` now wires quarantine alongside preflight / sentinel / dependency-doctor / completion-gate.
- **`Free/hooks/hooks.json`** — registers Claude Code native plugin path PostToolUse matcher `mcp__.*|WebFetch|Read` → `run-hook.cjs quarantine`.
- **`sentinel` SKILL.md** — listens `quarantine.notice.emitted` (escalate when same untrusted MCP namespace quarantined ≥5× in session — suggests prompt-injection attempt).
- **`integrity-check` SKILL.md** — listens `quarantine.notice.emitted` (bias toward stricter scanning of state files that incorporated quarantined external content).
- **`docs/ARCHITECTURE.md`** — Signal Catalog adds `quarantine.notice.emitted` and `external.content.received` rows.
- **`scripts/validate-signals.js`** — `external.content.received` added to `EXTERNAL_TRIGGER_SIGNALS` whitelist (entry point from PostToolUse runtime hook, not in-mesh emitter).

### Added (Hook Drift Reporter)

- **`rune doctor --hooks`** — new CLI flag. Reads `.claude/settings.json`, compares Rune-managed Free-preset entries against canonical `buildPreset(detectedPreset).hooks`, reports missing canonical entries (preset wired more than installed) + drifted entries (installed command shape differs from canonical). Tier-emitted entries (`${RUNE_PRO_ROOT}` / `${RUNE_BUSINESS_ROOT}`) filtered out — those are tier-managed and have separate check paths. Exit 0 always (reporter, not gate — operator decides what to do with findings). Use case: diagnostic before users file "skill is broken" issues; local drift is a common cause of unexplained hook behavior.
- **`compiler/commands/hooks/drift.js`** — new module exporting `checkHookDrift(projectRoot)` + `formatHookDriftResult(result)`. Sniffs preset from existing `detectPreset()`, falls back to gentle on mixed-preset (with explicit warning).
- **12 new tests** in `compiler/__tests__/hooks-drift.test.js` — clean preset, drift detection, missing entry detection, tier-entry filtering, parse-error handling, mixed-preset warning.

### Pro Pack (separate repo, separate version)

- **`@rune-pro/autopilot v1.3.0 → v1.4.0`** ships in parallel — new Step 8.7 ITERATION BUDGET AUDIT with split read-class (cap 600) / write-class (cap 150) circuit breaker. Auto-engages only when `.rune/autopilot-state.json` is present and unblocked — interactive cook sessions get a single existsSync no-op (~1ms) per tool call. Pro hooks manifest 1.0.1 → 1.1.0, `minFreeVersion: 2.17.0`. See `Pro/CHANGELOG.md` `autopilot-v1.4.0` entry.

### Tests

- 1367 / 1367 pass (was 1355 — added 12 hook-drift tests).
- `node compiler/bin/rune.js doctor`: 64 skills, 203 connections, mesh healthy, 0 errors.
- `node compiler/bin/rune.js doctor --hooks`: drift reporter clean on canonical install.
- `node scripts/validate-signals.js`: 108 signals, all signals valid.

### Honesty Constraints

- Advisory-only — hook fires AFTER model ingested raw `tool_response` body. An attacker who lands directive-shaped content in MCP output, fetched HTML, or uploaded markdown CAN still influence the model's first-turn behavior. The `[QUARANTINE-NOTICE]` only constrains turn 2 onward.
- NOT a replacement for `permissions.deny` egress control. The complete defense is layered: egress (deny) + content advisory (quarantine) + state validation (integrity-check). All three orthogonal — none replaces another.
- `<UNTRUSTED>...</UNTRUSTED>` markers are author-time pedagogy only. Adversarial close-tag spoofing in payloads defeats them as structural defense. Document call-out in `references/quarantine-discipline.md`.
- Structural quarantine (rewrite `tool_response` at boundary before model sees it) is NOT implementable in user-space until Anthropic ships a `PreToolResultCommit` hook. This skill upgrades to structural rewrite when that ships; until then, advisory + egress + state-scan is the honest stack.

---

## [2.16.1] - 2026-05-02

Maturity + housekeeping patch. No new features. Promotes `ba` to its first stable major (v1.0.0) after 10+ months and 13 minor cycles of production use across Pro autopilot multi-session handoffs and the v2.16 Synthesis Mode + Out-of-Scope WRITE workflow. Cleans 4 stale doc lines + 4 dead-signal warnings.

### Changed

- **`ba` v0.13.0 → v1.0.0** — first stable major. No functional changes. The skill has shipped 13 minor releases since first introduced (v0.1.0 → v0.13.0 covering Logic Consistency Check, Artifact Triad, Decision Stop-Loss, Synthesis Mode, Out-of-Scope WRITE, Step 1.5/1.6 read+write loop). Production-stable across BA solo runs, plan-handoff chain, autopilot Pro multi-session handoff, and review-intake Issue Triage Mode → BA grilling fork. Doctor `version maturity` warning now resolves.
- **`Free/CLAUDE.md`** — "Current Wave" caption synced to v2.16.0 (was stale at v2.15.0); test count line synced to 1,349 (was 1,152).
- **`scripts/validate-signals.js`** — added 4 Free-tier terminal-observability signals to `INTENTIONAL_BROADCAST_SIGNALS`: `oracle.failed`, `architecture.shallow.flagged`, `architecture.deletion.passed`, `invariants.seeded`. Cuts CI signal warnings from 30 to 26 (remaining 26 are paid-pack terminals that may gain future listeners — leaving as warnings preserves the dead-signal detector).

### Tests

- 1349 / 1349 pass, doctor clean (zero warnings — `ba` no longer flagged), mesh integrity ✓.

---

## [2.16.0] - 2026-05-01

"Skill Enrichment + Triage Workflow + Output Modes" — second graft pass from `mattpocock/skills` (MIT). Five workflow skills enriched with new behavioral patterns (feedback-loop ladder, vertical-slice planning, caveman output mode, synthesis-mode for BA, agent-brief variant for AFK handoff). Two skills extended into a triage workflow (review-intake Issue Triage Mode + ba Step 1.6 out-of-scope WRITE) — closes the read/write loop on `.out-of-scope/` records and adds a state machine for issue tracker intake. Zero new skills (62 → 62 free), honoring the "less skills, deeper connections" axis.

### Added

- **`debug` v1.2.0 — Step 0: Build Feedback Loop** — new `references/feedback-loop-ladder.md` with a 10-rank ladder (failing test → curl → CLI snapshot → headless browser → trace replay → throwaway harness → fuzz → bisection → differential → HITL script). Step 0 fires before hypothesis formation when repro is slow / non-deterministic / multi-component. Skip if existing repro is already one command, deterministic, < 5s. If loop construction takes > 10 min → triggers 3-Fix Escalation (architecture is the problem, not the bug). Codifies "the loop is the speed limit" — fast deterministic pass/fail signal turns debugging into mechanical bisection.
- **`plan` v1.6.0 — Vertical Slice Mode** — new `references/vertical-slice.md` with tracer-bullet decomposition rules, AFK / HITL slice classification, granularity rules (3-7 files / 1 acceptance criterion / fits in one phase file), per-task slice template. MUST-READ wired in Step 3 (Decompose into Phases). Each task = end-to-end path through schema + API + UI + test, demoable on its own. Stops "horizontal layer" planning that blocks on the slowest layer.
- **`context-engine` v1.2.0 — Caveman Output Mode** — new `references/caveman-mode.md`. Auto-activates on context ORANGE / RED via new `output.density.set` signal; manual trigger via "/caveman" / "be brief" / "less tokens". Strips filler, articles, hedging, pleasantries while preserving full technical accuracy (~75% reduction). Auto-clarity exceptions (revert ONE response, then resume): security warnings, irreversible-action confirmations, multi-step sequences, "explain"/"clarify" requests, root-cause diagnosis. First-response exemption (verbose first, caveman from response 2+).
- **`ba` v0.13.0 — Synthesis Mode (Step 1.4) + Out-of-Scope WRITE (Step 1.6)** — two complementary additions:
  - **Step 1.4 Synthesis Mode** (new `references/synthesis-mode.md`) — when prior conversation contains rich context (pasted spec > 200 words, > 1000 words discussion, continuation session, filled issue template), extract Requirements Document with **mandatory source citations**, then **confirm** instead of re-interview. Skip elicitation if all 5 dimensions filled. Re-asking what the user already told you is the second-most expensive bug.
  - **Step 1.6 Mid-Elicitation Reject WRITE** — complement to existing Step 1.5 READ. When user explicitly rejects a feature mid-elicitation ("scrap it", "drop it", "won't do this"), HARD-GATE writes `.out-of-scope/<slug>.md` before session end. Confirms durable rejection vs. deferral (deferrals route to backlog, not the rejection KB). Lexical-similarity gate (≥0.7 overlap) appends to existing files instead of duplicating. New emit `outofscope.recorded`. +1 tool (`Write`).
- **`context-pack` v0.3.0 — Agent Brief Variant** — new `references/agent-brief.md` for **async / durable handoff** (issue tracker queues, autopilot multi-session work, scheduled cron agents). Adds two principles on top of the standard packet: **durability over precision** (no line numbers in narrative, file paths only in Files Touched) and **behavioral, not procedural** (describe WHAT not HOW). Extra BLOCK-tier smell tests: Category line, Current/Desired behavior split, independently-testable acceptance criteria, type-named Key interfaces.
- **`review-intake` v1.3.0 — Issue Triage Mode** — new `references/issue-triage.md`. Modes split: PR Review (default) vs Issue Triage. State machine: needs-triage → needs-info / ready-for-agent / ready-for-human / wontfix. HARD-GATE: bugs MUST attempt reproduction before `ready-for-agent` (calls `rune:debug` Step 0 if multi-component or intermittent). Vague issues route to `rune:ba` Synthesis Mode for grilling. AGENT-BRIEF emission via `rune:context-pack` agent-brief variant. Wontfix-enhancement reuses Phase 4.5 (existing) `.out-of-scope/` write. Local-only fallback for users without `gh` / Linear MCP. New emits `triage.classified`, `agent.brief.ready`. +1 tool (`Bash`).
- **5 new mesh signals** — `output.density.set` (context-engine → orchestrators), `triage.classified` + `agent.brief.ready` (review-intake → observability + external issue tracker), `outofscope.recorded` (ba / review-intake → observability — discovered downstream via `.out-of-scope/` file scan, not signal listen). All registered in Signal Catalog.
- **`EXTERNAL_TRIGGER_SIGNALS` whitelist** — new validation concept in `validate-signals.js`. External-trigger signals are listened by skills but emitted by users / orchestrators from outside the mesh (entry points like `marketing.campaign.start`, `business.context.loaded`). Symmetrical to existing `INTENTIONAL_BROADCAST_SIGNALS` (emitted but no listener). Both whitelists are intentional skip-lists.

### Changed

- **`debug` Constraints** — added rule 10: MUST run Step 0 (Build Feedback Loop) before forming hypotheses on non-trivial bugs.
- **`plan` Sharp Edges** — added 3 entries: horizontal layer planning, slice-not-demoable, HITL marked liberally.
- **`context-engine` Step 4-5** — emit `output.density.set` to auto-activate caveman on ORANGE / RED.
- **`ba` Step 1.5** — relabeled "(READ)" to clarify split from new Step 1.6 "(WRITE)".
- **`context-pack` Output Format** — added "Variant: Agent Brief" section linking the new reference.
- **`review-intake` description** — broadened from "PR comments / external suggestions" to "PR comments OR issue tracker items"; Modes section added.
- **`marketing-psych` (Pro pack)** — removed `emit: null` / `listen: null` from frontmatter. The skill is reference-only and doesn't participate in the signal mesh; explicit nulls were producing validator errors.
- **`validate-skills.js` Done When check** — regex relaxed from line-anchored (`## Done When[^\n]*\n\n- `) to scope-aware (extract section, test for `\n- ` anywhere within). Fixes false-positive errors on skills using mode-based subsections (cook, doc-processor, docs, git, neural-memory).
- **`docs/SIGNALS.md`** — added 4 new signals to Workflow Lifecycle section.

### Tests

- 1331/1331 tests pass. No new test files added in this batch — enrichments hook into existing skill workflows. Two follow-up test additions queued for next minor: Done-When-with-parens regression test and INTENTIONAL_BROADCAST_SIGNALS membership assertions.

### Provenance

Patterns adapted from [`mattpocock/skills`](https://github.com/mattpocock/skills) (MIT). Round 1 (silent graft, undated): improve-architecture skill, CONTEXT.md format, design-it-twice, scout zoom-out, oracle-mode, grill one-at-a-time, out-of-scope-format. Round 2 (this release): the 5 enriched skills above. Round 2b (this release): triage workflow into review-intake + ba.

## [2.15.0] - 2026-04-27

"Second Opinion + Cross-Provider + Routing Clarity" — extends the `agent.stuck` chain with a stateless second-model semantic pivot, adds an async escalation primitive so heavy-model calls don't block the primary agent, gates expensive context bundles with a token-cost preview, fixes the silent Anthropic bias in 5 non-Anthropic adapters, and improves skill discoverability with quoted descriptions + "Use when…" hints on 13 ambiguous-name skills.

### Added

- **`adversary` v0.2.0 — Mode: oracle** — triggered by `agent.stuck` from `debug` (3 disproved hypotheses) or `fix` (2+ failed attempts). Dispatches a stateless second-model pass with explicit "no prior context" framing to break confirmation-bias loops. Bundle format is regex-validated (`[SYSTEM]` / `[USER]` / `### File N`), token-capped (100k bundle, 4k per file, 12 files max), citation-required reply contract. Secrets auto-redacted before dispatch. 2 new reference docs (oracle-mode, context-bundle-format), 3 new evals.
- **`session-bridge` v0.8.0 — Detach Mode** — async escalation protocol. When oracle-mode dispatches an opus-class second-opinion call, session-bridge writes `.rune/oracle-pending/<sessionId>.json` (pending record schema with idempotency hash, 10min default timeout, status state machine: pending → complete | failed). Primary agent (`cook` Phase 4 / `team` Phase 3) reattaches via filesystem poll between adjacent tasks instead of blocking. Cleanup of orphaned records (>24h) on every session start. 1 new reference doc (detach-protocol).
- **`context-engine` v1.1.0 — Mode: preview** — pre-flight cost gate. Caller (adversary/team/review/audit) emits `context.preview` BEFORE bundle build with file list + estimated token count. context-engine resolves caller-specific threshold and returns action (`proceed | warn | block`). Per-caller defaults: adversary 50k/100k, team 30k/80k, review 40k/100k, audit 60k/120k. Env override via `RUNE_CONTEXT_THRESHOLDS_<CALLER>`. 1 new reference doc (preview-gate).
- **Cross-provider model mapping** — 5 non-Anthropic adapters translate `model: opus|sonnet|haiku` to provider-correct names. codex → gpt-5-pro/gpt-5/gpt-5-mini. antigravity → gemini-3-pro/gemini-3-flash/gemini-3-flash-lite. opencode/openclaw/generic → tier:heavy/mid/light (provider-agnostic). claude/cursor/windsurf remain no-op (Anthropic backend understands native names).
- **Routing clarity sweep** — 43 SKILL.md descriptions now double-quoted (YAML safety). 13 ambiguous-name skills got explicit "Use when…" routing hints: ba, completion-gate, constraint-check, doc-processor, integrity-check, logic-guardian, onboard, preflight, sentinel-env, watchdog, worktree, hallucination-guard, mcp-builder.
- **4 new mesh signals**: `oracle.dispatched`, `oracle.response`, `oracle.failed`, `context.preview`. All registered in Signal Catalog with full emit/listen mapping.

### Changed

- **`debug` v1.1.0** — listens to `oracle.response`. After 3 disproved hypotheses, oracle-mode (semantic pivot) and scout zoom-out (structural pivot) fire in parallel. If `oracle.response` arrives with confidence=high + file:line citations, treated as new hypothesis H_oracle and tested directly (skip 3-cycle gate).
- **`fix` v1.0.x** — listens to `oracle.response`. After 2+ same-file fix failures, oracle-mode dispatches in parallel with scout zoom-out. Recommendations applied through normal validation gates.
- **`cook` Phase 4** — between tasks, glob `.rune/oracle-pending/*.json`; reattach pending dispatches to consume responses or continue with adjacent tasks.
- **`team` Phase 3** — pre-merge oracle reattach sweep ensures no worker stream is blocked on a pending dispatch before coordination.
- **5 adapters get MODEL_MAP**: codex.js, antigravity.js, opencode.js, openclaw.js, generic.js.

### Tests

- +71 tests across 5 new test files: `adapter-model-mapping.test.js` (18), `oracle-bundle-format.test.js` (19), `oracle-pending-schema.test.js` (16), `context-preview-signal.test.js` (13), `skill-description-quality.test.js` (5). Existing 1,260 tests remain green. Total: 1,331.

### Docs

- `docs/ARCHITECTURE.md` — new "Cross-Provider Model Mapping" subsection (tier mapping table, no-op rules, fallback behavior). Signal Catalog +4 (`oracle.dispatched`, `oracle.response`, `oracle.failed`, `context.preview`); `agent.stuck` listeners updated to include adversary.
- `CLAUDE.md` — version reference updated.
- `README.md` — What's New section for v2.15.0.

## [2.14.0] - 2026-04-27

"Deep Modules" — interface as test surface. Adds the `improve-architecture` skill with controlled vocabulary + numeric depth/leverage/locality scoring, hardens TDD against horizontal slicing, persists rejected feature requests in `.out-of-scope/`, makes context-pack handoffs durable, forces real diversity in brainstorm parallel exploration, and adds zoom-out + explore-first micro-utilities.

### Added

- **`improve-architecture` skill v0.1.0** (NEW L2, opus) — surfaces deepening opportunities with controlled vocabulary (Module/Interface/Implementation/Depth/Seam/Adapter/Leverage/Locality), numeric scoring (1-5 per axis), 4 dependency categories (in-process / local-substitutable / remote-owned / true-external), deletion-test verdicts (vanish/concentrate/redistribute), and structured YAML proposal payloads for `surgeon` to consume. 5 reference docs (language, deepening, interface-design, scoring, evals).
- **`test` v1.3.0** — Vertical Slicing HARD-GATE blocks horizontal-test-batching (`bulk_test_count <= 1` enforced), commit-pair audit trail (`test:` + `feat:` per cycle) verified by completion-gate, shape-test smell detector (banned: returns/has property/is defined; required: accepts/rejects/produces/...). 3 new reference docs (vertical-tdd, mocking-policy, test-quality), 5 evals.
- **`ba` v0.11.0** — Step 1.5 Out-of-Scope Match Check (≥0.8 confidence surfaces prior rejection), Step 2.0 Explore-First HARD-GATE (questions require prior tool-call evidence), Step 2.6 CONTEXT.md Cross-Reference Gate (grep verifies user assertions before recording), Step 7.5 Glossary Sharpen with conflict gate (≥0.7 overlap → user choice). 3 new reference docs (out-of-scope-format, context-md-format, explore-first).
- **`journal` v0.4.0** — 3-criteria ADR scoring gate (reversibility + surprisingness + tradeoff_strength, sum >= 11, each axis >= 3), counter-test (rejected alternative required), score-bearing filename pattern `ADR-NNN-<slug>-s<score>.md`. 1 new reference doc (adr-criteria).
- **`review-intake` v1.2.0** — Phase 4.5 Rejection KB Write — every OUT OF SCOPE verdict produces a durable `.out-of-scope/<concept>.md` (or appends to existing); lexical-similarity gate prevents duplicate concepts.
- **`context-pack` v0.2.0** — v2 brief template with mandatory `### Out of scope` and `### Type Surface (durable)` sections, Phase 4.5 regex smell tests (BLOCK on file:line / "line N" / narrative paths; WARN on bare path mentions), behavioral-verb whitelist for Acceptance Criteria. 2 new reference docs (durability-rules, brief-template), 5 evals.
- **`brainstorm` v0.6.0** — Design-It-Twice mode for parallel-subagent interface exploration, 4 standard constraints (C1 minimize / C2 maximize-flexibility / C3 optimize-common-case / C4 ports-and-adapters), diversity-score gate (Jaccard over feature vectors, floor 0.4, threshold 0.6), opt-in hybrid synthesis. 1 new reference doc (design-it-twice).
- **`scout` v0.4.0** — Phase 4.5 Zoom-Out Mode triggered by `agent.stuck` signal; 3-layer ascent (target / siblings / callers) capped at 8 modules per layer, output is Mermaid map.
- **`fix` v1.0.x** — emits `agent.stuck` after 2+ consecutive same-file fix failures.
- **`debug` v1.1.x** — emits `agent.stuck` after 3 disproved hypothesis cycles.
- **`surgeon`** — Calls/Called By updated to consume `improve-architecture.proposal` payloads; replace-don't-layer rule for tests after deepening.
- **5 new mesh signals** registered in Signal Catalog: `tdd.horizontal.violation`, `architecture.shallow.flagged`, `architecture.deletion.passed`, `outofscope.match`, `agent.stuck`.

### Tests

- +81 tests across 6 new test files: `improve-architecture.test.js` (17), `out-of-scope-format.test.js` (9), `adr-scoring.test.js` (10), `context-md-format.test.js` (7), `context-pack-smell-tests.test.js` (13), `diversity-score.test.js` (11), `zoom-out-output.test.js` (8). Existing 1,179 tests remain green. Total: 1,260.

### Docs

- `docs/ARCHITECTURE.md` — Signal Catalog +5, skill counts updated (L2 29 → 30, total 62 → 63), Project Artifacts section adds `.out-of-scope/`, `CONTEXT.md`, score-bearing ADR filenames.
- `CLAUDE.md` — skill counts updated, improve-architecture added to L2 list.
- `README.md` — What's New section for v2.14.0.

## [2.13.0] - 2026-04-23

Script Contract + @rune-pro/media pack. Formalizes the helper-script output contract across the ecosystem, adds 9-tier binary detection to sentinel-env, and ships the long-planned Media pack closing the raster-image gap in Pro.

### Added

- **`@rune-pro/media` pack v1.0.0** — 3 skills (image-generator, prompt-engineer, asset-pipeline), 9 reference files, 3 helper scripts. Supports 5 providers (Codex CLI / DALL-E / Replicate / Stability AI / local SD). 4-gate safety check on prompts (trademark, public-figure, prompt-injection, uncanny-precondition). Multi-resolution + WebP/AVIF + EXIF strip pipeline. Seeds from [darkamenosa/codex-imagen](https://github.com/darkamenosa/codex-imagen) (MIT).
- **`sentinel-env` v0.3.0** — 9-tier binary detection pattern (explicit → skill env → tool env → generic env → platform bundle → PATH → package-manager prefix → platform common dirs → release archive names). Replaces flat `which` lookup.
- **`skill-forge` v1.8.0** — Phase 5.25 "Script Contract": mandatory stdout=paths / stderr=diagnostics / `--json` / `--debug` / `--smoke` / `--prompt-file` / `--dry-run` / semantic exit codes (0/1/2/3/4/124) / OpenClaw artifact-dir resolution for all helper scripts. HARD-GATE on pre-ship.
- **OpenClaw adapter artifact convention** — `generateManifest` emits `artifactConvention` field (output-dir priority + output contract + exit codes). Formalizes cross-adapter de-facto convention.
- **Skill-count-aware description** — OpenClaw manifest description now templated on actual skill count.

### Tests

- +2 tests in `openclaw-adapter.test.js` (artifactConvention field, description-scaling)
- Existing 1,177 tests remain green

### Docs

- `docs/ARCHITECTURE.md` — 4 new signals in catalog (media.request, media.prompt.optimized, media.image.generated, media.assets.processed)
- `CLAUDE.md` — Pro pack list updated with @rune-pro/media
- `README.md` — What's New section for v2.13.0

## [2.12.3] - 2026-04-20

Advisory doctor check for cross-platform tier hook coverage. Closes the Phase 5 Auto-Discipline L2 backlog — the acceptance criterion was marked ✅ in v2.12.0 but never implemented. Non-breaking, advisory only (never flips `healthy: false`).

### Added
- **`rune doctor` tier-coverage check** — warns when a paid tier's hooks are installed unevenly across detected platforms. Example: Pro hooks present in `.claude/settings.json` but no `rune-pro-*` files under `.cursor/rules/` → doctor suggests `rune hooks install --preset gentle --tier pro --platform all`.
- **Required env var check** — when a tier manifest declares `requires: ["RUNE_PRO_ROOT"]` but the var is unset, doctor warns that installed commands will fail at runtime.
- **`listDetectedTiers(projectRoot)`** in `compiler/commands/hooks/tiers.js` — iterates `TIER_ENV_VARS`, returns per-tier status (found, manifestPath, version, requires, requiresOk, requiresMissing).
- **`checkTierCoverage({projectRoot})`** in `compiler/doctor.js` — per tier, checks every `detectPlatforms()` result via `platformHasTier()`. Claude scans settings.json for `${RUNE_<TIER>_ROOT}` substring; Cursor/Windsurf/Antigravity scan rule/workflow dirs for `rune-<tier>-*` files (Windsurf also checks `.windsurf/rules/`).

### Tests
- +30 tests (10 new in `compiler/__tests__/hooks-doctor-tier.test.js`, +20 from downstream wiring)
- 1,177 total (up from 1,147)

### Docs
- `docs/HOOKS.md` — new "Doctor tier-coverage check" section

## [2.12.2] - 2026-04-19

Hotfix for v2.12.1 — version sync across ancillary manifests. Same functionality as v2.12.1, no API changes.

### Fixed
- **Version sync drift**: `plugin.json`, `marketplace.json`, `docs/index.html`, and `ROADMAP.md` were left at 2.12.0 during the v2.12.1 bump, causing `npm run doctor` (and therefore CI + Publish Release workflows) to fail. v2.12.1 tag is retained on GitHub but was never published to npm — v2.12.2 is the first npm-published release of the cross-tier compatibility wave.

## [2.12.1] - 2026-04-19

Cross-tier compatibility polish — same release wave as v2.12.0. No breaking changes.

### Added
- **`minFreeVersion` manifest field** — tier manifests can declare a minimum Free compiler version. `rune hooks install --tier pro` now throws an actionable upgrade error when the local Free is too old (e.g. installing Pro v1.0.1+ against Free < 2.12.1). Prevents silent-failure combinations.
- **`assertFreeVersionCompat()` / `parseSemver()` / `compareSemver()` / `getFreeVersion()`** — exported from `compiler/commands/hooks/tiers.js` for downstream tooling
- **Intentional broadcast signal allowlist** (`INTENTIONAL_BROADCAST_SIGNALS` in `scripts/validate-signals.js`) — signals legitimately fire-and-forget across tiers (e.g. `autopilot.downgraded` emitted by Pro for observability) no longer trigger "unlistened signal" warnings

### Changed
- **"Could not locate tier manifest" error** rewritten with actionable guidance — shows both search locations (env var + monorepo sibling), suggests three concrete fixes (set env, clone sibling, drop `--tier` flag), and links to docs. Replaces the previous one-liner

### Tests
- +13 regression tests (8 for minFreeVersion gate, 2 for error message shape, 3 for signal allowlist)
- 1,165 total (up from 1,152)

## [2.12.0] - 2026-04-19 — "Auto-Discipline"

Rune shifts from **library** to **runtime**. Any agent with Rune installed now auto-fires quality gates at the right moment — no manual skill recall required. 5-phase auto-discipline plan complete.

### Added
- **`rune hooks install`** — writes native hook entries for `.claude/settings.json` (Claude Code). `PreToolUse` / `PostToolUse` / `Stop` auto-invoke preflight, sentinel, dependency-doctor, completion-gate. Presets: `gentle` (WARN), `strict` (BLOCK), `off` (uninstall)
- **Multi-platform hooks** — same install command targets Cursor (`.cursor/rules/rune-*.mdc`), Windsurf (workflow + cascade-rule pair), Antigravity (rule-inject). `--platform all` auto-detects installed IDEs
- **`rune hooks install --tier pro[,business]`** — tier-tagged hook manifests. Pro ships `context-inject` / `context-sense` / `rune-pulse` across all four platforms via declarative `$RUNE_PRO_ROOT/hooks/manifest.json`. Free compiler stays tier-agnostic
- **`rune hooks status --tier pro`** — per-tier coverage report (installed / missing / requires-env)
- **`rune onboard`** INVARIANTS.md seeding — scans project for load-bearing rules, writes scaffold to `.rune/INVARIANTS.md`, injects marker into CLAUDE.md
- **logic-guardian v0.3.0** — consumes `.rune/INVARIANTS.md` in pre-edit gate
- **session-bridge v0.7.0** — emits `invariants.loaded` signal at session start
- **autopilot v1.1.0** (Pro) — listens to `invariants.loaded`, downgrades autonomous → semi-auto on invariant match
- **docs/HOOKS.md** — capability matrix per platform (Free + Pro tiers)

### Security
- Tier-name validator (`TIER_NAME_RE`) prevents path traversal via `--tier ../etc`
- Env-sourced tier roots re-anchored via `path.resolve` so `RUNE_*_ROOT=../` can't escape
- `isRuneStatusLine()` tightened to installer-produced shapes only — user statusLines containing the `rune-pulse` substring no longer silently deleted on uninstall
- Manifest `overrides` field now consumed (`stripHooksBySkill`) — migrates legacy tier entries to new skill names

### Positioning
- **Library → Runtime**: skills no longer passive. `cook`, `preflight`, `sentinel`, `completion-gate` auto-invoke at their natural trigger points
- Differentiator vs ClaudeKit (80 passive skills) and gstack (35 passive skills)

### Stats
- +1152 tests (was 1091 — +26 Phase 5 + 5 review-fix regression + 30 prior phases)
- 4 new compiler modules: `commands/hooks/{install,status,uninstall,tiers,merge,presets}.js`, `adapters/hooks/{claude,cursor,windsurf,antigravity,tier-emitter}.js`
- Biome lint clean, doctor healthy, mesh 62 skills / 194 reciprocal connections

## [2.11.0] - 2026-04-12

### Added
- **DX Review Mode** — audit v0.4.0: Addy Osmani's 8 developer experience principles with scoring rubric and browser-pilot integration
- **Autopilot routing** — skill-router Tier 1 entry for Pro autopilot (keywords: auto, autopilot, autonomous, "làm hết", "đi ngủ")
- **plan v1.5.0** — autopilot as suggested_next after plan approval (Pro-conditional)
- **cook v2.4.0** — remediation cycle counter, upstream inconsistency protocol
- **problem-solver v0.4.0** — Cynefin, SWOT, PESTLE, Porter's Five Forces, ethics framework
- **Auto-publish CI** — GitHub Actions workflow for npm + ClawHub on tag push

### Fixed
- **8 dead mesh wires** — asymmetric Calls/Called By entries across retro, incident, sentinel, onboard, marketing, scaffold
- **5 workflow gaps** — hotfix chain (cook), API versioning check (review), monorepo mode (team+scaffold), progressive rollout (deploy), upgrade campaign (dependency-doctor)
- Stale 61-skill references in landing page thumbnail

## [2.10.0] - 2026-04-06

### Added
- **graft skill** (NEW L2) — port features from external repos with 5-dimension challenge gate
- **plan v1.4.0** — Feature Map system: auto-maintained `.rune/features.md`
- **Mesh Signals v2** — 23 active signals, 14 mesh gaps fixed, signal dispatch ordering

## [2.9.0] - 2026-04-04

### Added
- **marketing v0.4.0** — anti-AI copy rules, expanded SEO audit with schema markup guide
- **Pro growth pack v1.1.0** — 3 new skills + 6 enriched with SEO Machine patterns

## Wave: Design & Quality Enrichment — 2026-04-02

> Enrichment-only work folded into the v2.9.0 release tag (no dedicated version bump at the time). Logged here retroactively on 2026-04-22 for changelog completeness.

### Design
- **design skill** enriched with mood-to-constraint mapping (moods → design tokens), UI-SPEC contract as frontend skill input, 6-pillar audit rubric (accessibility, hierarchy, motion, contrast, typography, spacing), bento archetypes, animation timing ladder
- **UI preflight hook** — design-system token drift check before component generation

### Quality
- **review** — per-function test gap detection (flags functions with no direct test coverage, not just module-level)
- **sentinel** — config leak detection in `.env`, `config/*`, shell history files
- **skill-forge** — Security Model section required per new skill (threat surface, secrets handling, input validation)

## [2.8.0] - 2026-04-01

### Added
- **Anti-Loop Intelligence** — 7 core skills enriched with Memento-Skills patterns
- **cook v2.1.0** — observation/effect ratio tracking, budget-aware phase progression
- **debug v1.0.0** — known error pattern catalog (8 archetypes + fingerprinting)
- **fix v0.8.0** — recovery policy matrix (8 error types → structured actions)

## [2.7.0] - 2026-03-31

### Added
- **Deep Knowledge** — OpenGnothia + Pro enrichment wave
- **context-engine v0.8.0** — compaction technique + stream processing
- **session-bridge v0.5.0** — structured cumulative memory
- **retro v0.3.0** — milestone progressive analysis
- **mcp-builder v0.4.0** — multi-provider adapter pattern
- **onboard v0.4.0** — AI-driven interview mode
- **cook v2.0.0** — prompt-as-API-contract pattern
- **perf v0.3.0** — token budget tracking

## [2.6.0] - 2026-03-30

### Added
- **Mesh Signals** — event-driven skill communication, 17 signals, 15 skills wired
- **`rune status`** — CLI neofetch dashboard (tiered Free/Pro/Biz, --json)
- **`rune visualize`** — interactive mesh graph (Canvas 2D, hover/click/filter)
- **566 tests** → **946 tests** (signals, hooks, status, visualizer)

## [2.5.0] - 2026-03-25

### Added
- **Compiled Intent Mesh (CIM)** — compile-time `skill-index.json` generation with intent keywords, adjacency graph, and chain predictions
- **intent-router hook** — UserPromptSubmit hook that auto-suggests skill routing based on prompt analysis against compiled index
- **Privacy Mesh** — three-tier pre-tool guard (ALLOW/WARN/BLOCK) with content scanning for AWS keys, GitHub tokens, Stripe keys, etc.
- **Per-project privacy config** — `.rune/privacy.json` for custom BLOCK/WARN/ALLOW patterns and elevated skills
- **Skill-aware elevation** — sentinel, review, audit bypass WARN tier; BLOCK tier cannot be bypassed
- **Split pack auto-discovery** — compiler discovers skill files from `skills/` subdir when `format: split` packs have no explicit manifest
- **550 tests** — 18 new tests for skill-index generation, hook behavior, and split pack discovery

### Fixed
- **Command injection** in `version-sync-check.js` — replaced `execSync` with `execFileSync`
- **Dynamic doctor threshold** — skill count no longer hardcoded, scans source directory
- **Split pack builds** — packs with `format: split` but no `skills:` YAML array now build correctly

### Changed
- Skill count: 60→61 (L3: +1 slides)
- Hook count: 8→10 (intent-router, pre-tool-guard rewrite)
- Pre-tool-guard: simple WARN → three-tier Privacy Mesh with content scanning

## [2.4.0] - 2026-03-24

### Added
- **Scripts Bundling** — compiler copies `scripts/` directories and resolves `{scripts_dir}` placeholders in skill output
- **slides** skill (L3) — presentation/slide generation utility
- **Mesh Contract** — `.rune/contract.md` enforced by cook and sentinel

### Changed
- Skill count: 59→60 (L3: 26→27)

## [2.3.0] - 2026-03-22

### Added
- **Tier Override** — compiler resolves Pro/Business skills over Free counterparts with `discoverTieredPacks()`
- Skill-level merging for tiered packs (Pro overrides Free, Business overrides both)
- 8 tests for tier override functionality

### Changed
- Compiler emitter supports multi-tier pack resolution

## [2.2.6] - 2026-03-18

### Improved
- **cook v1.0.0** — Two-stage Mid-Run Signal Detection (keyword fast-path for Cancel/Pause/Status/Steer + context classification for longer messages), Hash-Based Tool Loop Detection (3x warn, 5x force stop, content-aware stuck detection)
- **debug v0.6.0** — Hash-Based Evidence Loop Detection (re-read/re-test/re-grep detection), hypothesis category diversity rule (Data/Control Flow/Environment/State must rotate across cycles)

### Sources
- nextlevelbuilder/goclaw (832★) — two-stage intent classification, SHA256-based loop detection

## [2.2.5] - 2026-03-18

### Improved
- **ba v0.3.0** — Structured Elicitation Frameworks (PICO, INVEST, Jobs-to-be-Done) with decision table for framework selection per requirement type
- **research v0.3.0** — Minimum 3 Complementary Sources HARD-GATE, source type taxonomy, domain diversity rule, triangulation-based synthesis
- **completion-gate v1.4.0** — Default-FAIL QA mindset HARD-GATE, adversarial validation checklist, skeptic sweep on weakest claims

### Sources
- K-Dense claude-scientific-skills (170 skills, literature-review PICO pattern)
- msitarzewski/agency-agents (50.8k★, Default-FAIL QA mindset)

## [2.2.4] - 2026-03-17

### Improved
- **plan v0.6.0** — Workflow Registry 4-view (by Workflow, Component, User Journey, State)
- **team v0.5.0** — NEXUS Handoff Templates with metadata/context/deliverables/quality/evidence
- **cook v0.9.0** — NEXUS-enhanced Cook Report with Deliverables table + Acceptance Criteria tracking

### Sources
- msitarzewski/agency-agents (50.8k★)

## [2.2.3] - 2026-03-15

### Improved
- **7 core skills enriched** from CLI-Anything (17.4k★), GSD (30.8k★), taste-skill (3.4k★)
- test v0.5.0, verification v0.5.0, cook v0.8.0, plan v0.5.0, hallucination-guard v0.3.0, sentinel-env v0.2.0, completion-gate v1.3.0

## [2.2.2] - 2026-03-14

### Improved
- **4 core skills enriched** from superpowers (89k★)
- review v0.3.0, review-intake v1.1.0, skill-forge v1.2.0, completion-gate v1.2.0

## [2.2.1] - 2026-03-14

### Added
- **Enforcement Upgrade** — Antigravity-level IDE compliance across all platforms
  - skill-router v1.2.0: 5-type Request Classifier (CODE_CHANGE|QUESTION|DEBUG|REVIEW|EXPLORE), File Ownership Matrix, Self-Verification HARD-GATE, Routing Proof line
  - brainstorm v0.4.0: Problem Restatement requirement, Dynamic Questioning (P0/P1/P2)
  - cook v0.6.0: Clarification Gate (2-question minimum), Phase Transition Protocol
  - `compiler/transforms/compliance.js`: distributes enforcement preamble to all non-Claude platform builds
- **L4 Pack Enrichment** — all 13 free packs now rated Deep (500+ lines)
  - @rune/ecommerce 675→1212: multi-currency, fraud detection, checkout optimization, search/filtering, webhooks
  - @rune/content 382→1567: search integration, newsletter, scheduling, accessibility, rich media, analytics
  - @rune/gamedev 393→1513: multiplayer/networking, audio, input, ECS, particles, camera, scene management
- Antigravity Kit gap analysis documentation

### Changed
- Compiler pipeline: 7→8 stages (added compliance transform after subagents, before hooks)
- Free pack total lines: 8,253→11,096
- Grand total across 19 packs: 14,170→17,013

## [2.2.0] - 2026-03-09

### Added
- **OpenCode adapter** — 8th supported platform
- **Skills catalog page** — browsable skill listing
- Guides and documentation updates

## [2.1.1] - 2026-03-12

### Added
- **tools: field** on all 55 skills — permission scope per skill
- **@rune-pro/sales** pack (6 skills, private repo)
- **@rune-pro/data-science** pack (7 skills, 1356 lines)
- **@rune-pro/support** pack (6 skills, 802 lines)
- **@rune/chrome-ext** pack (6 skills, 995 lines, FREE)

### Changed
- L4 Tier 1 packs enriched: ui 225→947, security 216→536, backend 257→678, saas 276→805
- Pricing model: subscription → lifetime ($49 Pro, $149 Business)
- Pro packs moved to private repo (rune-kit/rune-pro)

## [2.1.0] - 2026-03-11

### Added
- **6 new skills** (55→58 after adversary + sentinel-env later): ba, scaffold, docs, git, mcp-builder, doc-processor
- **cook v0.5.0**: Phase-aware execution, phase-file resume, master plan tracking
- **plan v0.4.0**: Amateur-Proof Template with master plan + phase files
- **@rune-pro/product** pack (6 skills, 1253 lines)
- **@rune/trading**: experiment-loop skill

### Changed
- Skill count: 49→55 (L1: 4→5, L2: 23→26, L3: 21→23)
- Mesh connections: 170+→200+

## [2.0.0] - 2026-03-08

### Added
- **Multi-platform compiler** — 3-stage pipeline (Parse → Transform → Emit)
- 6 compiler transforms: cross-refs, tool-names, frontmatter, subagents, hooks, branding
- 5 platform adapters: claude, cursor, windsurf, antigravity, generic
- CLI: `npx @rune-kit/rune init|build|doctor`
- All 49 skills compile to ALL platforms with zero knowledge loss

### Changed
- Architecture: from Claude-Code-only to multi-platform mesh

## [1.5.1] - 2025-03-05

### Added
- **Agent Skills standard compliance** — adopted frontmatter fields from Anthropic's official skills spec.
- `context: fork` on all L1 orchestrators (cook, team, launch, rescue) — run in isolated subagent context.
- `disable-model-invocation: true` on side-effect skills (launch, deploy, incident) — prevents Claude from auto-triggering deployments or incident responses.
- `user-invocable: false` on internal L3 utilities (completion-gate, constraint-check, integrity-check, context-engine, scope-guard, worktree, skill-router) — Claude-only background skills.
- Dynamic context injection (`!`command``) on skill-router — injects live routing overrides and skill metrics before Claude reads the routing table.
- Pushy descriptions on all L1 orchestrators — prevents undertriggering per Anthropic's best practice.
- Explicit `skills[]` array in marketplace.json listing all 49 skill paths.

## [1.5.0] - 2025-03-05

### Added
- **logic-guardian** (L2, Quality group) — protects complex business logic from accidental AI deletion/overwrite. Maintains `.rune/logic-manifest.json`, enforces pre-edit gates, validates post-edit diffs.
- **trade-logic** skill in `@rune/trading` extension — trading-specific logic preservation: entry/exit specs, indicator parameter registry, production-backtest sync, state machine documentation, backtest result linkage.
- **docs/TRADE-MATRIX.md** — complete NxN skill-to-skill delegation matrix (4 matrices: L1->L2, L2<->L2, L1/L2->L3, L3->L3 exceptions).
- Plugin instruction feed for proactive skill usage across all projects.
- Session-start hook loads `logic-manifest.json` when present.
- CHANGELOG.md (this file).

### Changed
- Skill count: 48 -> 49 (L2 hubs: 22 -> 23).
- Mesh connections: 160+ -> 170+.
- Updated skill-router routing table with logic-guardian entry.
- Updated ARCHITECTURE.md, README.md, marketplace.json with new counts.

## [1.4.0] - 2025-03-03

### Added
- Behavioral contexts (dev, research, review modes) injected via `.rune/active-context.md`.
- Pre-compact hook preserves critical context before auto-compaction.
- Enhanced cook with L4 extension pack detection (Phase 1.5).
- Enhanced launch with artifact dependency scanning.
- Cross-IDE analysis documentation.

## [1.3.0] - 2025-02-28

### Added
- H3 Intelligence: mesh analytics, adaptive routing, community packs.
- metrics-collector hook captures skill invocations to tmpdir JSONL.
- context-watch extended with tool counters and session timestamp.
- post-session-reflect flushes metrics to `.rune/metrics/`.
- audit Phase 8: Mesh Analytics (`/rune metrics`).
- skill-router Step 0: adaptive routing via `routing-overrides.json`.
- cook Phase 8: skill-sourced metrics and auto routing overrides.
- `/rune pack` commands for community L4 packs.
- `docs/COMMUNITY-PACKS.md` guide.

## [1.2.0] - 2025-02-27

### Added
- Wave 2: SAST skill, constraint-check skill.
- Pre-tool-guard hook, secrets-scan hook.
- Updated plugin manifest with hook definitions.

## [1.1.0] - 2025-02-26

### Added
- Option A lean upgrade: 10 patches across existing skills, 2 new skills, 1 hook.
- skill-forge and review-intake skills.

## [1.0.0] - 2025-02-25

### Added
- Initial release: 44 core skills across 5-layer mesh architecture.
- L0 Router (skill-router), L1 Orchestrators (cook, team, launch, rescue).
- L2 Workflow Hubs and L3 Utilities.
- 12 L4 Extension Packs.
- Cross-session persistence via `.rune/` directory.

---

## Archived README release highlights (v2.6.0 – v2.32.0)

Until v2.33.0 the README carried a running "What's New" section for every release. It moved here verbatim when the README was rewritten for the v2.33.0 "Everywhere" release, so nothing is lost; the dated entries above remain the authoritative changelog.

### Highlights (v2.32.0 — Drawing the Mesh)

> **v2.32.0 (2026-08-16):** Rune can finally draw. A new `diagram` skill (`media` group) renders editorial architecture, flowchart, sequence, state, ER, and swimlane figures as self-contained HTML/SVG — inline CSS, inline SVG, no Mermaid renderer, no remote images. v0.1 shipped ten visual types, seven semantic patterns (fan-in queues, attempt stage frameworks, unbroken policy traces…), a 9-node complexity budget, mandatory orthogonal connectors, and a machine-checked geometry gate (`self_check.py` + `verify_geometry.py`). v0.2 added extract-then-redraw for Mermaid sources (`.mmd`/fenced blocks) behind a hard trust boundary — labels are inert data, never instructions — with exit codes that make parse/usage/integrity failures checkable. v0.3 added `loop`, `layers`, `data-flow`, `process`, and routing of seven semantic patterns onto layout types; status is always text (`PASS`/`FAIL`/`BLOCKED`), never color-only. `ba`, `scout`, `docs`, `slides`, and `sentinel` now offer `diagram` as `suggested_next`, and `docs` hands off with an explicit `rune:diagram` reference — the mesh is now 67 core skills / 248 connections with a clean orphan gate. Separately, the `quarantine` hook was silently mute: registered `async: true`, which Claude Code never lets inject `additionalContext`; it is now synchronous and block reasons actually reach the model. 1,659 tests.

#### Previous (v2.31.0 — Measured, Not Grepped)

> **v2.31.0 (2026-08-01):** Three checks that passed without measuring anything, and two motion rules that were confidently wrong. `review` and `preflight` checked that `prefers-reduced-motion` *appeared* in a file — but a guard existing is not the finding. They now catch the failures that grep clean: a dead branch where `if (reduced) return` runs before the end-state helper, one-shot `matchMedia` with no `change` listener, `duration: 0` on sequence-as-content, `0s` while something awaits `transitionend`, and JS timelines (GSAP/Motion/Lenis) that a CSS media query cannot stop. MOTION-CRAFT `§10` is now role-first — is the sequence the content, or is it decorating a result that exists either way? — with four reduce strategies instead of "fewer and gentler". Two motion rules were fixed outright: `ease-in` is wrong on arrival but **right on departure and falling**, and easing chosen by *name* says nothing about whether a large rotation strobes — `peak = maxSlope × travel / duration` against a ~30°/frame ceiling, so a 360° turn needs ~1050ms on ease-out-expo (slope 5.26) and ~365ms on a sine-ish curve (1.82). New `§14 SVG motion mechanics` covers user units vs screen pixels, `pathLength`, per-instance ids, and the six SVGO plugins that destroy an animated SVG at build time. Finally, `completion-gate` gains rule 6 — **a tool that measured nothing promotes nothing**: "no difference found" and "no measurement taken" are the same output, so a null result promotes a claim to OBSERVED only once the instrument is shown capable of returning something else, and `verification` now requires every clean result to carry the size of what it examined. 1,653 tests.

#### Earlier (v2.30.3 — Say What You Mean)

> **v2.30.3 (2026-07-29):** Claude Code 2.1.218 changed `context: fork` to run **in the background by default** (`opt out with background: false`), and six Rune skills were relying on the old default without saying so — `cook`, `team`, `launch`, `rescue` (every L1 orchestrator), plus `scout` and `docs-seeker`. A background fork reports back as a task notification instead of returning in-line, which silently breaks any caller that needs the result: `cook` waiting on `scout` is exactly that shape, and it fails looking like the sub-step did nothing. All six now declare `background: false`, and `validate-skills.js` fails on any fork skill that leaves it unstated — writing that gate is what surfaced four of the six. Measured honestly: on 2.1.220 in headless mode a 12-second fork returned in-line either way, so this removes a dependency on an unstated default the vendor has announced changing, rather than fixing a reproduced break. 1,653 tests.

#### Earlier (v2.30.2 — Blocked, With a Reason)

> **v2.30.2 (2026-07-29):** Finishes the hook I/O sweep, plus the fault that sweep uncovered. Claude Code shows the model **only stderr** for an exit-2 block, and `pre-tool-guard` explained itself on stdout — so a blocked read surfaced as `hook error: […]: No stderr output`. The block worked; the model just never learned why, and could only guess whether to stop or route around it. New `emitBlock()` writes the reason to stderr (Claude Code) and the envelope to stdout (Codex), then exits 2 — verified end-to-end by the model quoting the reason back. Three hooks v2.30.1 missed are also fixed: `quarantine` hand-built its envelope and shipped it with `process.stdout.write` right before `process.exit(0)`, while `auto-format` and `typecheck` printed bare `console.log` with no envelope at all (unflushed on Claude Code, rejected outright by Codex). Two new repo-wide gate tests — no hook writes stdout directly, no hook reads stdin asynchronously — so a new hook cannot reintroduce either. 1,651 tests.

#### Earlier (v2.30.1 — Hooks That Land)

> **v2.30.1 (2026-07-29):** Five hooks had been running, exiting 0, and reaching nobody — nothing logged an error, so the hook layer looked healthy while contributing nothing. Two independent faults, each fatal on its own: **`process.stdout.write` from an exit handler is not guaranteed to reach a piped stdout** (most hooks emit via `captureConsole`, which flushes on exit — the envelope was built, "written", and lost; now `fs.writeSync(1, …)`), and **a hook that collects stdin with an async listener has its stdout discarded by Claude Code** even when the write is synchronous (new `hooks/lib/hook-stdin.cjs` reads with `readFileSync(0)`; `intent-router`, `context-watch`, `metrics-collector`, `pre-tool-guard`, `quarantine` converted). Both isolated by differential test — identical hooks, one variable at a time — and confirmed by the model quoting hook-injected context back. Separately, `intent-router` never had an index to read: `skill-index.json` is emitted at build time and Claude Code doesn't compile, so all five candidate paths were missing and it exited silently on every prompt since it shipped. New `scripts/build-skill-index.js` generates it at the plugin root with a `--check` staleness gate in CI. It was also registered `"async": true`, which drops `additionalContext` outright. 1,649 tests.

#### Earlier (v2.30.0 — Tier Restored)

> **v2.30.0 (2026-07-29):** Rune's model tier table had quietly stopped applying on Claude Code, and had been wrong in **23 of 66 places** for longer than that. `agents/*.md` is a hand-written parallel copy of each skill's tier; nothing generated it from `skills/` and no check compared the two, so they drifted — `cook` said opus in one file and sonnet in the other, `verification` said sonnet and haiku. `skills/*/SKILL.md` is now the single source of truth, every pair agrees, and a new **`validateAgentSync`** gate fails CI on any future drift, alongside a model-split check and a warning for a top-level `model` that cannot take effect. Where the two disagreed the tier was decided by role, with one rule overriding both old values: **a gate never runs below sonnet** — `completion-gate`, `constraint-check`, `integrity-check`, `hallucination-guard`, and `verification` exist to catch unverified claims, so running them cheaper than the agent they audit defeats the point. Separately: tiering only ever applied through spawned subagents, and on Opus 5 the harness tells the model not to spawn them unless asked — so every tier assignment had become a silent no-op. `scout` and `docs-seeker` now declare `context: fork` + `model: haiku` and route through the Skill tool instead; verified end-to-end on Opus 5 by per-model billing showing `claude-haiku-4-5`. `cook` deliberately declares no model — an orchestrator inherits the session model, because choosing Opus for a session is a deliberate act. 1,647 tests.

#### Earlier (v2.29.1 — One-Command Update)

> **v2.29.1 (2026-07-24):** v2.29.0 documented the update flow; this release automates it. New **`rune update`** command — one-shot updater for an already-configured project: `git pull --ff-only` any detected Pro/Business tier repos (env var → sibling dir, same detection as setup; a failed pull **aborts loudly**, never a silent half-update), re-runs the managed setup rewrite in place non-interactively (your installed platforms, preset, and tiers are detected from the existing hook config — no prompts), then verifies with doctor + hook drift and reminds Codex users to re-trust `/hooks` only when `.codex/hooks.json` actually changed. Flags: `--no-pull`, `--preset`, `--tier`, `--dry`. Plus: "Updating" sections in all three tier READMEs. Docs-and-CLI patch — no skill or mesh changes. 1,641 tests.

#### Earlier (v2.29.0 — Codex Native)

> **v2.29.0 (2026-07-23):** Codex stops being a compile target that happens to work and becomes a **first-class native runtime**. The Codex adapter now emits everything current Codex supports natively — `.agents/skills/`, project-scoped agent TOML (`.codex/agents/rune-{heavy,standard,fast}.toml`), a dedicated synchronous hook adapter targeting `.codex/hooks.json` (Codex silently skips async handlers), MCP config, and tier-aware compilation so Free/Pro/Business stacks resolve exactly as on Claude Code. The mesh validator was fixed at the root — `Calls (outbound)` is now the single authoritative edge inventory, acknowledged by the target's `Called By` — moving the canonical count from 209 to **248 connections** (same mesh, honest count; doctor now fails CI on any stale claim). Doctor also grew a cross-tier audit: Business metadata (28 pack skills, 4 orchestrators), $149 pricing, 13-platform count, and JSON-schema validation of the new `docs/config-schema.json` + hooks manifest schema. All XLabs remote-MCP references now go through `XLABS_MCP_TOKEN` — plaintext bearer values are forbidden. 1,615 tests pass.

#### Earlier (v2.28.0 — Reasoner's Blind Spots)

> **v2.28.0 (2026-07-22):** Completes the reasoning wave. Every addition targets one failure class: **a check that feels done because the model re-read its own work and agreed with itself.** `problem-solver` (v0.6.0) gains a **model failure-mode table** beside its human-bias table — pattern-match satisfaction, template hijack, fluent≠true, prior-as-fact, completion pressure, surface blindness — plus three tells that you are inside one right now (instant confident answer; a stated detail your draft never used; two failed attempts in the same framing). `verification` (v0.8.0) gains the **Constraint Loop** for deliverables carrying a mechanically checkable constraint on their own surface form (banned characters, exact counts, strict formats) — a class Rune had no coverage for: expand the constraint before drafting, verify with a tool, re-scan the whole artifact, ship byte-for-byte. `design` (v0.9.0) gains **render blindness** — a checklist item ticked from source is a prediction, and the imagined render is always flattering; visual items are marked 👁 and are ticked from a render or marked ASSUMED. Advisory throughout, no new skills.

#### Earlier (v2.27.0 — Calibrated Output)

> **v2.27.0 (2026-07-22):** Rune had one opinion about response shape — `caveman`, optimising token count — and no rule for what a style may **not** compress. That gap had teeth: caveman's "hedging dies" list auto-activates at ORANGE/RED context and deleted phrases like *"I'm assuming the migration ran"*, promoting an unverified claim into observed grammar at exactly the point in a session where the agent is most likely to be wrong. New **output-mode layer** (`context-engine`) holds every mode behind one activation contract and a five-rule precedence list — **shape is negotiable, substance is not**: calibration > evidence > a skill's `## Output Format` > safety > actionability > economy. New **`actionable` mode** optimises distance-to-doing (next action first, steps numbered, position restated each turn) and stacks with caveman. New **claim discipline** in `completion-gate` types every load-bearing statement OBSERVED / DERIVED / PRIOR / ASSUMED — *hallucination is an unverified claim wearing the grammar of an observation* — and adds a `DECLARED` verdict so an honest hedge is recorded as an open item, never scored as a lie.

#### Earlier (v2.26.2 — Hook Output Contract)

> **v2.26.2 (2026-07-22):** The other half of the Codex wiring fix — v2.26.1 made the hook matchers fire, this makes the hooks **succeed**. Codex parses hook stdout as JSON and reports anything else as `hook: <Event> Failed`, discarding the output; Rune's hooks printed bare `[Rune: ...]` lines, so every hook that loaded on Codex ran, exited 0, and had its output thrown away. Hooks now emit the envelope both runtimes accept — `hookSpecificOutput.additionalContext` for context events, `systemMessage` otherwise — which is Claude Code's documented contract too, not a Codex branch. Verified live against codex-cli 0.145: the same hook goes `SessionStart Failed` → `SessionStart Completed`.

#### Earlier (v2.26.1 — Codex Wiring)

> **v2.26.1 (2026-07-22):** Rune's runtime hooks were silently inert on **Codex CLI**. `hooks/hooks.json` is loaded by both Claude Code and Codex — Codex reads `<plugin>/hooks/hooks.json`, the same path, and maps the event names — but every tool matcher named only Claude's tools. Codex has no `Read`, `Write`, `Edit` or `Bash` tool; it issues `shell_command`, `exec`, `apply_patch`, `view_image`, `spawn_agent`. So the privacy gate and the secret scanner matched nothing and never fired. Matchers now name both platforms' tools (plain alternation — Claude behaviour is byte-for-byte unchanged), and `pre-tool-guard` reads the target path out of a Codex `apply_patch` payload (`*** Update File: <path>`), which is what makes it an actual gate there instead of a no-op. Codex skips `async` hooks; current releases therefore ship a separate synchronous `hooks/codex-hooks.json` through the native Codex plugin manifest.

#### Earlier (v2.26.0 — Motion Craft)

> **v2.26.0 (2026-07-18):** Rune's UI mesh gains a deep **motion authority**. New reference `skills/design/MOTION-CRAFT.md` is the canonical source for animation decisions: the *should-it-animate* frequency gate (never animate keyboard/100+-per-day actions), easing decision tree with strong custom curves, per-element duration budgets (UI under 300ms, modals/drawers exempt to 500ms), physicality rules (never `scale(0)`, origin-aware popovers, press feedback), spring physics (damping/response, velocity handoff, momentum projection, rubber-banding), interruptibility (transitions vs keyframes, `@starting-style`), motion performance, reduced-motion, and a reverse-lookup vocabulary glossary. `design` (v0.8.0) loads it whenever a domain involves motion and gains an advisory motion-audit mode. `review` (v1.5.0) adds **Motion Craft Checks** — an advisory lens that fires only on motion diffs, flagging `ease-in` on UI, `scale(0)` entrances, animation on high-frequency actions, layout-property animation, and more, citing MOTION-CRAFT for exact fixes. `perf` (v0.6.0) adds **Step 5.5 Motion Performance** — GPU-property, Framer-Motion-shorthand, and recalc-storm detection ranked in the Cost Impact Hierarchy. Advisory-first throughout (no new HARD-GATEs) — enrichment only, mesh unchanged at 66 skills.

#### Earlier (v2.25.0 — Council)

> **v2.25.0 (2026-07-11):** New **`council`** L3 primitive — genuinely decorrelated multi-perspective gathering. Detects installed AI CLIs, fans a question across distinct model families (external CLIs when present, subagents when not), gates off-topic/malformed voices, normalizes claims (anchor-first + shared-evidence arbiter fallback — prose similarity never counts), and arbitrates inline with an honest `NO_DECORRELATION` stamp when fewer than 2 real model families answered. Wired into 4 consumers: `adversary` (CRITICAL-tier plans), `review` (high-blast-radius diffs), `brainstorm` (Design-It-Twice candidate judgment), `problem-solver` (high-stakes conclusions) — every integration explicitly refuses to launder a same-family run as independent confirmation. **Live-dogfooded same day**: a real 3-voice self-test (external `grok` dispatch + 2 subagent fallbacks) independently converged on a real gap — "confirmed" `model_family` was CLI-brand identity, not verified backend identity, letting two CLIs redirected to the same backend (BYOK/proxy override) defeat the gate — fixed before shipping. **Pro**: `council-cockpit` (separate repo) adds a read-only live panel + cost-aware allocation + history-informed family weighting, PRE-council advisory only — Free never depends on Pro. Mesh now 66 skills / 208 connections / 45 signals.

#### Previous (v2.24.0 — Market Refresh)

> **v2.24.0 (2026-07-11):** Model lineup + platform adapters refreshed to the mid-2026 landscape. Claude tiers across the mesh → **Opus 4.8 / Sonnet 5 / Haiku 4.5**; the **Codex** adapter initially targeted GPT-5.6 `sol` / `terra` / `luna`. Current releases use `sol` plus `terra` at different reasoning efforts because `luna` is not a valid current Codex model. **Fable 5** is positioned as an API-only frontier **oracle** target rather than a routing tier (opus stays the ceiling). **Windsurf → Devin Desktop** rebrand documented (emission kept on `.windsurf/`, which Devin still reads). New **goal-first advisory** in `plan`/`ba` to leverage native `/goal` + Managed Agents Outcomes. CI 1572/1572.

> **v2.23.0 (2026-07-04):** Seven platform adapters move to the **Agent Skills open standard** (dir-per-skill `SKILL.md`, discovered and lazy-loaded by each platform's native loader). The headline fix: **Codex** dropped `.codex/skills/` from its scan list, so compiled skills were only findable via the AGENTS.md pointer — agents kept "re-finding" the path mid-session. Codex now emits to **`.agents/skills/`** (scanned CWD → repo root). Same treatment across the fleet: **cursor** `.cursor/rules/*.mdc` → `.cursor/skills/` (Cursor 2.4+ Skills, on-demand instead of always-on), **windsurf** → `.windsurf/skills/` (Cascade Skills), **copilot** → `.github/skills/`, **qoder** → `.qoder/skills/`, and **gemini/qwen** drop their all-skills-always-on context bombs (GEMINI.md bundle, QWEN.md `@import` wall) for native `.gemini/skills/` / `.qwen/skills/` + slim pointer files — a big context-window win on those platforms. Runtime hooks intentionally stay on `.cursor/rules` / `.windsurf/rules` (always-on is correct for hook context). Also fixes a YAML double-escaping bug that corrupted compiled frontmatter for skills with quoted descriptions on 6 platforms, and a duplicate `scripts/` copy in dir-per-skill builds. If you previously built for Codex/Cursor/Windsurf/Copilot/Gemini/Qwen/Qoder: re-run `npx @rune-kit/rune build` and delete the old output dirs. CI 1571/1571.

#### Previous (v2.22.2 — Convergence, Dogfooded)

> **v2.22.2 (2026-07-04):** Patch: `rune setup` now installs tier skills into the Claude Code PLUGIN CACHE (newest version dir) instead of the executing package's own root — npx runs were copying Pro skills into npx's ephemeral cache (invisible to the plugin runtime, 'Unknown skill: rune:autopilot' returned), and source-checkout runs polluted the git tree. **v2.22.1:** tier-hook loader accepts PreCompact + SessionStart lifecycle events — required by Pro hooks v1.2.0 (context-reset). **v2.22.0:** The v2.21.0 gates went through a live-fire dogfood: fresh executor agents (zero author context) ran `converge` and `verification` Level 3.5 against a fixture with a dead Submit button, a handler-less Export button, a navigation-anchor decoy, and a declared placeholder. **Both gates caught the dead button with file:line evidence and zero false positives** — and the 16 ambiguities the executors reported became spec fixes: converge v0.2.0 adds a `deferred-debt` class (declared design debt can no longer force a false escalation), a `Plan Claims vs Reality` section (tasks marked `[x]` whose code doesn't exist — surfaced first-class), and derived story verdicts; verification v0.7.0 gets FAIL-dominates precedence, per-route reverse checks, and server/static entry-point exemptions. The dogfood fixture itself shipped as the seed of **`npm run eval`** — a behavioral eval harness that runs a fresh headless agent against fixture repos and asserts outcomes, because structural validation can't prove a skill makes an agent behave. Pro `autopilot` v1.6.0 now explicitly runs Phase 6.5 CONVERGE in autonomous mode.

#### Previous (v2.21.0 — Convergence)

> **v2.21.0 (2026-07-03):** Kills the most expensive silent failure in AI-built apps: **the dead button** — UI renders, click does nothing, backend never existed. New `converge` skill (65th) re-reads your spec/plan/contracts as the sole source of intent and scans the ACTUAL code for `missing` / `partial` / `contradicts` / `unrequested` gaps, appending remediation tasks until spec and code converge (`cook` Phase 6.5, max 2 rounds then honest escalation). The whole chain got teeth: `ba` v1.2.0 emits story-sliced specs (P1/P2/P3 priorities, per-story **Independent Test**, **Key Entities**), `plan` v1.7.0 emits **contracts-first boundary artifacts** (`data-model.md` + `contracts/` + `quickstart.md`) with a P1 zero-coverage HARD-GATE and a Data→Logic→Endpoint→UI ordering law (UI is structurally last), `verification` v0.6.0 adds **Level 3.5 INTERACTION WIRED** (traces button → handler → route across React/Svelte/Vue syntax), `completion-gate` v1.9.0 makes the E2E flow trace mandatory for UI+data diffs (single-phase included), and `deploy` v0.8.0 warns before shipping UI+data changes with no wiring evidence. 3 new mesh signals (`convergence.gaps`, `convergence.clean`, `integration.verified`). Every gate is diff-scoped — legacy debt warns, new work fails.

#### Previous (v2.20.0 — Spec Discipline)

> **v2.20.0 (2026-07-02):** Closes the "plan without spec" gap — a `brainstorm → plan → cook` chain no longer skips `ba`. Two new gates (`brainstorm` spec-presence + `cook` Phase 0 **Spec-Backfill Gate**) force requirements before code on every bypass path, not just brainstorm's. Batch also lands `ba` v1.1.0 (EARS `FR-n` functional-requirements layer), `adversary` v0.4.0 (reasoning-mode catalog + steelman-first), and a context-hook fix (session_id keying — no more false "100% compact"). Mesh **204 connections**, 1,559 tests.

> **v2.19.0 (2026-06-20):** New `rune dashboard` verb renders Rune's flagship **human-visible artifact** — a self-contained HTML "Codebase Briefing + Governance Scorecard" you can open in a meeting with no server, no CDN, no telemetry, nothing leaving the machine. The headline is the governance/value **verdict** (0-100 score with honest `—` empty-state), not a code graph — the buyer's codebase graph lives in the **Understand** tab (node/edge filters, domain view with flow steps, guided tour, node inspector, PNG/SVG/JSON export, keyboard-accessible canvas). Five-tab IA: Verdict → Govern / Measure / Understand / Improve. **Tier-aware** — Free sees verdict + measure, **Pro** adds a "My Lens" cost/ROI persona, **Business** unlocks the full Governance Scorecard (gate-outcome ledger + compliance coverage). Honest by design: empty states render `—` not fabricated numbers, and Free/Pro see an upsell that *describes* value rather than fake data. XSS-hardened + 100% self-contained. Internals: `comprehension.js` split 3584 → 1255 LOC (browser app extracted to `comprehension-client.js`, byte-identical output). Built on existing onboard / autopsy / analytics / mesh generators — original work, no external dependency. CI 1558/1558.

#### Previous (v2.18.1 — Setup Installs Tier Skills, Not Just Hooks)

> **v2.18.1 (2026-05-17):** Bug fix — `rune setup --tier pro|business` now copies the tier's `skills/` directories into the Free plugin's `skills/` folder. Before this fix, paid tiers shipped hooks only, so `rune:autopilot` (Pro) returned `Unknown skill: rune:autopilot` because the SKILL.md was at `Pro/skills/autopilot/` but invisible to the Claude Code plugin runtime. New `installTierSkills` in `compiler/commands/setup.js` runs after `installHooks`, copies each `<tierRoot>/skills/<name>/` into `<runeRoot>/skills/`, idempotent (skips existing — protects Free skills from clobber and user-edited Pro skills from stomp), with path-traversal guard + symlink rejection + partial-copy cleanup + version-drift detection. Paired with Pro `autopilot-v1.5.0` (Step 0 LOAD now reads user-message context for plan path — same pattern cook uses). 25/26 setup tests pass (1 skipped on Windows — symlink test needs admin/dev-mode). Full CI 1444 tests.

#### Previous (v2.18.0 — Cross-Platform Reach + Discipline Tightening)

> **v2.18.0 (2026-05-15):** Compiler grew from 8 → 13 platforms with five new adapters: **Aider** (per-skill `aider/rules/` + auto-generated `.aider.conf.yml` `read:` array), **GitHub Copilot CLI** (`.github/instructions/*.instructions.md` w/ documented `applyTo` YAML), **Gemini CLI** (bundled `GEMINI.md` for single-file context), **Qoder** (`.qoder/rules/` + AGENTS.md), **Qwen Coder** (`qwen/skills/` + `QWEN.md` with `@import`). New `adapter.generateExtraFiles()` hook with path-traversal guard + frozen stats snapshot — replaces ad-hoc adapter special-cases (codex AGENTS.md migrated). Discipline tightening: `design` v0.6.0 adds Step 2.9 Rules 4/5/6 (measurable constraints, no #000/#fff/lorem ipsum, CJK-first font stack); `skill-forge` v1.9.0 adds soft `examples/` convention for output-format skills; `sentinel-env` v0.4.0 expands Tier 8 binary detection (Bun, Cargo, Deno, Volta, asdf, proto). New `CONTRIBUTING.md` "What we don't accept" non-goals section. Source: graft from `nexu-io/html-anything` (Apache-2.0). CI 1435/1435.

#### Previous (v2.17.1 — One-Command Setup Wizard)

> **v2.17.1 (2026-05-06):** New `rune setup` interactive wizard collapses the multi-step `cd <project> && export RUNE_PRO_ROOT && rune hooks install --preset gentle --tier pro` workflow into one command — auto-detects Pro/Business tiers across env var / sibling / well-known paths, asks for scope (current project / global) + preset, installs hooks. New `--global` flag on `rune hooks install` writes to `~/.claude/settings.json` (every Claude Code session, regardless of project). Non-interactive mode via `--here` / `--global` / `--tier` / `--preset` / `--dry` flags. Anti-paywall — wizard ships in Free, NOT Pro/Business (tier-agnostic infrastructure UX). Doc sweep: README "One-Command Setup", HOOKS.md restructure, agent skill-routing row for "set up rune". CI 1376/1376.

#### Previous (v2.17.0 — Quarantine + Hook Drift Reporter)

> **v2.17.0 (2026-05-06):** New L3 skill `quarantine` ships a PostToolUse advisory hook for untrusted external content (MCP user-content, WebFetch, upload Reads). Honest scope: hook lands `[QUARANTINE-NOTICE]` in next-turn `additionalContext`, biasing the model to treat prior external content as data — NOT structural defense. Layered against `permissions.deny` (egress) + `integrity-check` (state). Default trusted-MCP allowlist (linear / github / jira / atlassian / Drive / neural-memory) skips advisory; operator extends at `~/.claude/quarantine.d/trusted-mcp-allowlist.txt`. Per-session disable via `QUARANTINE_DISABLE=1`. Wired into `rune hooks install --preset gentle|strict`. New `rune doctor --hooks` drift reporter. CI 1367/1367.

#### Previous (v2.16.1 — Skill Enrichment + Triage Workflow + Output Modes)

> **v2.16.1 patch (2026-05-02):** `ba` v0.13.0 → v1.0.0 first stable major (no functional changes — maturity stamp). Doc/signal hygiene: CLAUDE.md "Current Wave" synced; 4 terminal-observability signals whitelisted in `validate-signals.js`. CI 1349/1349.



- **`debug` v1.2.0 — Step 0: Build Feedback Loop** — 10-rank ladder (failing test → curl → CLI snapshot → headless browser → trace replay → throwaway harness → fuzz → bisection → differential → HITL script). Codifies "the loop is the speed limit" — a fast deterministic pass/fail signal turns debugging into mechanical bisection. Skip if repro is already < 5s and deterministic; > 10 min loop construction triggers 3-Fix Escalation (architecture is the problem).
- **`plan` v1.6.0 — Vertical Slice Mode** — tracer-bullet task decomposition. Each task = end-to-end path through schema + API + UI + test, demoable on its own. AFK / HITL classification. Stops "horizontal layer" planning that blocks on the slowest layer.
- **`context-engine` v1.2.0 — Caveman Output Mode** — auto-activates on context ORANGE / RED (or `/caveman`). Strips filler / articles / hedging / pleasantries while preserving full technical accuracy (~75% output reduction). Auto-clarity exceptions for security warnings, destructive-action confirmations, multi-step sequences, root-cause diagnosis.
- **`ba` v1.0.0 — Synthesis Mode + Out-of-Scope WRITE** — when prior conversation has rich context (pasted spec, > 1000 words, continuation session), extract Requirements Document with source citations and confirm instead of re-interviewing. Step 1.6 closes the `.out-of-scope/` write loop: explicit mid-elicitation rejections produce a durable `.out-of-scope/<slug>.md` record so future sessions don't re-litigate.
- **`context-pack` v0.3.0 — Agent Brief Variant** — durable handoff format for AFK agents (issue tracker queues, autopilot multi-session work). Behavioral over procedural; type names over file:line. Survives codebase drift between handoff and execution.
- **`review-intake` v1.3.0 — Issue Triage Mode** — new mode for issue tracker items (PR Review remains default). State machine: needs-triage → needs-info / ready-for-agent / ready-for-human / wontfix. Repro-first HARD-GATE for bugs (calls `debug` Step 0 if multi-component). Vague issues route to `ba` Synthesis Mode for grilling. AGENT-BRIEF emission for `ready-for-agent`.
- **5 new mesh signals** — `output.density.set`, `triage.classified`, `agent.brief.ready`, `outofscope.recorded` + `EXTERNAL_TRIGGER_SIGNALS` whitelist concept (symmetric to `INTENTIONAL_BROADCAST_SIGNALS`).
- **Validator cleanups** — `validate-skills.js` Done-When regex relaxed (scope-aware, supports mode-based subsections); 9 pre-existing validation errors cleaned. `validate-signals.js` gained `EXTERNAL_TRIGGER_SIGNALS` set.
- **Provenance** — second graft pass from [`mattpocock/skills`](https://github.com/mattpocock/skills) (MIT). Round 1 had silently grafted 7 patterns (improve-architecture, CONTEXT.md, design-it-twice, zoom-out, oracle-mode, grill, out-of-scope); Round 2 + 2b documented + extended.

#### Previous (v2.15.0 — Second Opinion + Cross-Provider + Routing Clarity)

- **`adversary` v0.2.0 — Mode: oracle** — when `agent.stuck` fires from `debug` (3 disproved hypotheses) or `fix` (2+ failed attempts), oracle-mode dispatches a stateless second-model pass with explicit "no prior context" framing. Bundle format is regex-validated (`[SYSTEM]` invariant role-priming + `[USER]` template + `### File N`), token-capped (100k bundle, 4k per file, 12 files max), citation-required reply contract. Secrets auto-redacted. Breaks the confirmation-bias loop that scout's zoom-out (structural pivot) cannot.
- **`session-bridge` v0.8.0 — Detach Mode** — async escalation primitive. Heavy-model second-opinion calls (1-10 min wall time) no longer block the primary agent. `.rune/oracle-pending/<sessionId>.json` is the rendezvous file; idempotent dispatch (bundleHash-keyed); 10min default timeout; 24h orphan cleanup on session start. `cook` Phase 4 and `team` Phase 3 reattach via filesystem poll between adjacent tasks.
- **`context-engine` v1.1.0 — Mode: preview** — pre-flight cost gate. Caller emits `context.preview` BEFORE bundle build with file list + estimated tokens (chars × 0.25). Per-caller thresholds: adversary 50k/100k, team 30k/80k (per worker), review 40k/100k, audit 60k/120k. Action enum `proceed | warn | block`. Override via `RUNE_CONTEXT_THRESHOLDS_<CALLER>`. Stops `team` parallel workstreams from silently blowing $20 of Opus tokens.
- **Cross-provider model mapping** — 5 non-Anthropic adapters now translate `model: opus|sonnet|haiku` to provider-correct names. **codex** → gpt-5.6-sol / gpt-5.6-terra / gpt-5.6-terra. **antigravity** → gemini-3-pro / gemini-3-flash / gemini-3-flash-lite. **opencode / openclaw / generic** → tier:heavy / tier:mid / tier:light (provider-agnostic). claude / cursor / windsurf remain no-op (Anthropic backend understands native names).
- **Routing clarity sweep** — all 63 SKILL.md descriptions now double-quoted (YAML safety). 13 ambiguous-name skills got explicit "Use when…" routing hints so skill-router doesn't have to guess: ba, completion-gate, constraint-check, doc-processor, integrity-check, logic-guardian, onboard, preflight, sentinel-env, watchdog, worktree, hallucination-guard, mcp-builder.
- **4 new mesh signals** — `oracle.dispatched`, `oracle.response`, `oracle.failed`, `context.preview`. All registered in Signal Catalog with full emit/listen mapping. `agent.stuck` listeners updated to include adversary in addition to scout.
- **1,331 tests** — +71 from v2.14.0 across 5 new test files: adapter-model-mapping (18), oracle-bundle-format (19), oracle-pending-schema (16), context-preview-signal (13), skill-description-quality (5).

#### Previous (v2.14.0 — Deep Modules)

- **`improve-architecture` skill (NEW L2, opus)** — controlled vocabulary (Module / Interface / Implementation / Depth / Seam / Adapter / Leverage / Locality), numeric depth-leverage-locality scoring (1–5 each), 4 dependency categories, structured proposal payloads.
- **TDD vertical-slicing HARD-GATE** — `test` v1.3.0 catches "horizontal slicing" (5 tests before any GREEN), commit-pair audit trail, shape-test smell detector.
- **`.out-of-scope/` knowledge base** — `ba` v0.11.0 reads, `review-intake` v1.2.0 writes. Stops re-litigation of rejected features.
- **CONTEXT.md inline-sharpen + ADR 3-criteria gate** — `journal` v0.4.0 only opens an ADR when sum ≥ 11 + each axis ≥ 3.
- **Agent Brief durability** — `context-pack` v0.2.0 regex smell tests block stale paths/line numbers.
- **Design-It-Twice mode** — `brainstorm` v0.6.0 with constraint-pinned parallel subagents + diversity score gate.
- **Zoom-out + explore-first micro-utilities** — `scout` v0.4.0 listens for `agent.stuck`; `ba` Step 2.0 HARD-GATE requires tool-call evidence.

#### Previous (v2.13.0 — Script Contract + Media Pack)

- **`@rune-pro/media` pack v1.0.0** — new Pro pack: raster image generation across 5 providers (Codex CLI, DALL-E, Replicate, Stability AI, local SD), prompt engineering with 4-gate safety check (trademark, public-figure, prompt-injection, uncanny-precondition), batch asset pipeline with multi-resolution variants + WebP/AVIF conversion + EXIF strip.
- **`sentinel-env` v0.3.0** — 9-tier binary detection for hard-dependency checks.
- **`skill-forge` v1.8.0** — new Phase 5.25 "Script Contract" — helper scripts must follow stdout=paths / stderr=diagnostics / `--json` opt-in / semantic exit codes. HARD-GATE on pre-ship verification.
- **OpenClaw adapter** — `generateManifest` now declares `artifactConvention`.

#### Previous (v2.12.0 — Auto-Discipline)

- **Runtime auto-discipline** — `rune hooks install` wires native hooks on Claude Code, Cursor, Windsurf, Antigravity so `preflight`, `sentinel`, `completion-gate` auto-fire before tool use. No more "remember to invoke the skill."
- **Three presets** — `strict` (blocking gates), `gentle` (warnings, default), `off` (uninstall). Idempotent install / uninstall with full restore of user hooks.
- **Multi-tier hook layering** — `--tier pro` / `--tier business` stack paid-tier hooks on top of Free using a tier-tagged manifest at `$<TIER>_ROOT/hooks/manifest.json`. Free compiler stays tier-agnostic (MIT-clean).
- **logic-guardian v0.3.0** — `rune init` now auto-seeds `.rune/INVARIANTS.md` with project-detected rules (money math, state machines, payment flows). Preflight reads it as a hard gate.
- **session-bridge v0.7.0** — emits `context.compact.imminent` signal; cook/plan/team listen and checkpoint work before compaction.
- **autopilot v1.1.0** (Pro) — honors the hooks manifest; runs overnight with the same blocking gates your interactive sessions enforce.
- **Security** — tier name sanitization (path-traversal-safe), precise `statusLine` detection (no false-positive uninstall of user commands), `overrides` migration for legacy hook entries.
- **1,152 tests** — +31 from v2.11.0 covering hooks adapter, tier manifest loader, override migration, and review regressions.

#### Previous (v2.11.0)

- **Mesh integrity** — 8 dead wires fixed, 5 workflow gaps closed (hotfix chain, API versioning, monorepo mode, feature flags, dependency upgrade campaigns)
- **audit v0.4.0** — DX Review Mode: Addy Osmani's 8 developer experience principles with scoring rubric and browser-pilot integration
- **cook v2.4.0** — remediation cycle counter + upstream inconsistency protocol
- **problem-solver v0.4.0** — Cynefin, SWOT, PESTLE, Porter's Five Forces, ethics framework
- **plan v1.5.0** — autopilot suggested_next: autonomous execution path for Pro users after plan approval
- **Autopilot routing** — skill-router Tier 1 entry for Pro autopilot ("auto", "làm hết", "đi ngủ" → autonomous mode)

#### Previous (v2.10.0)

- **marketing v0.4.0** — anti-AI copy rules (banned phrases, 5 hook types, specificity mandate), expanded SEO audit with schema markup guide (10 types + `@graph` pattern), programmatic SEO awareness (4 playbooks), optional Pro content-scorer/cro-analyst integration
- **Pro growth pack v1.1.0** — 3 new skills (content-scorer, cro-analyst, marketing-psych) + 6 existing skills enriched with SEO Machine patterns

#### Previous (v2.8.0)

- **Anti-Loop Intelligence** — 7 core skills enriched with execution loop detection, saturation analysis, error pattern matching, artifact folding, budget-aware progression, and recovery policy routing
- **cook v2.1.0** — observation/effect ratio tracking (detects stuck agents reading without writing) + budget-aware phase progression with hard caps on replans, quality retries, and session tool calls
- **completion-gate v1.8.0** — execution loop audit: classifies tool calls as observation vs effect, flags imbalanced ratios and repeating sequences in gate reports
- **scout v0.3.0** — info saturation detection: tracks entity discovery rate and content similarity to stop scanning when diminishing returns detected
- **research v0.4.0** — diminishing returns detection: monitors new-entity ratio and result overlap across searches to skip redundant queries
- **context-engine v0.9.0** — artifact folding: large tool outputs (>4000 chars or >120 lines) saved to `.rune/artifacts/` with compact preview in context
- **debug v1.0.0** — known error pattern catalog: 8 error archetypes (STATELESS_LOSS, MODULE_NOT_FOUND, TYPE_MISMATCH, ASYNC_DEADLOCK, etc.) with recovery hints + error fingerprinting for dedup
- **fix v0.8.0** — recovery policy matrix: classifies errors into 8 types (INPUT_REQUIRED→PROMPT_USER, TIMEOUT→RETRY, POLICY_BLOCKED→ABORT, etc.) before attempting fixes
- **Source attribution cleanup** — removed all enrichment credit lines from skill files to reduce context noise

#### Previous (v2.7.0)

- **Deep Knowledge** — 8 core skills enriched with battle-tested patterns: context compaction, structured cumulative memory, milestone analysis, multi-provider adapters, AI-driven interview, prompt-as-API-contract, token budget tracking, incremental stream processing
- **946 Tests** — compiler + signals + hooks + scripts + status + visualizer validation

#### Previous (v2.6.0)

- **Mesh Signals** — event-driven skill communication via frontmatter. Skills declare `emit` and `listen` signals; compiler builds a signal graph in `skill-index.json`. 23 signals across 15 core skills
- **Signal Validation** — `scripts/validate-signals.js` checks orphan listeners (hard error), unlistened emitters (warning), signal naming conventions
- **Mesh Contract** (v2.5.0) — `.rune/contract.md` project-level invariants enforced by cook + sentinel as hard gates
- **Tier Override** — Pro/Business packs override Free packs with skill-level merging
- **Scripts Bundling** — compiler copies `scripts/` directories, resolves `{scripts_dir}` placeholders
