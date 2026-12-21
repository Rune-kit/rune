/**
 * OpenCode artifact generation — shared by the compiler adapter and the hooks
 * installer so both write byte-identical files.
 *
 * OpenCode 2 made four surfaces native: skills, agents, commands and plugins.
 * Rune ships all four:
 *
 *   .opencode/skills/rune-<name>/SKILL.md   skill mesh (already emitted)
 *   .opencode/agents/rune-<name>.md         subagents, one per source agent
 *   .opencode/commands/rune.md              /rune router command
 *   .opencode/plugins/rune/index.ts         v2 hooks plugin (preflight, sentinel,
 *                                           dependency-doctor, quarantine, stop gate)
 *   .opencode/opencode.json                 Rune-owned MCP + permission entries
 *
 * V1 used the singular plugin directory and a different plugin API, so the
 * plugin path/shape is selected by the detected runtime major. Agents, commands
 * and skills keep the plural directory names because both majors discover them.
 */

import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

export const OPENCODE_PLUGIN_ID = 'rune';
export const OPENCODE_AGENTS_START = '<!-- rune:opencode:start -->';
export const OPENCODE_AGENTS_END = '<!-- rune:opencode:end -->';
export const OPENCODE_CONFIG_PATH = '.opencode/opencode.json';
export const OPENCODE_SERVE_URL = 'http://127.0.0.1:8787/mcp';

/** Every wired gate, in the order the plugin calls them. */
export const OPENCODE_WIRED_SKILLS = Object.freeze([
  'preflight',
  'sentinel',
  'dependency-doctor',
  'quarantine',
  'completion-gate',
]);

/**
 * Directory/file layout for one OpenCode major.
 * @param {1|2|string|number} version
 */
export function opencodePaths(version) {
  const v1 = Number(version) === 1;
  return {
    version: v1 ? 1 : 2,
    agentsDir: '.opencode/agents',
    commandsDir: '.opencode/commands',
    pluginPath: v1 ? '.opencode/plugin/rune.js' : '.opencode/plugins/rune/index.ts',
    pluginDir: v1 ? '.opencode/plugin' : '.opencode/plugins/rune',
  };
}

// ─── Frontmatter (agent/command sources are simple YAML) ───

function stripQuotes(value) {
  const trimmed = String(value).trim();
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return trimmed.slice(1, -1);
    }
  }
  if (trimmed.length >= 2 && trimmed.startsWith("'") && trimmed.endsWith("'")) return trimmed.slice(1, -1);
  return trimmed;
}

/**
 * Parse the scalar/list subset used by `agents/*.md` and `commands/*.md`.
 * Supports `key: value`, `key:` followed by `- item` lines, and quoted scalars.
 *
 * @param {string} raw
 * @returns {Record<string, string|string[]>}
 */
export function parseFrontmatterLite(raw) {
  const out = {};
  let current = null;
  for (const line of String(raw).split('\n')) {
    if (!line.trim() || line.trim().startsWith('#')) continue;

    const item = line.match(/^\s*-\s+(.+)$/);
    if (item && current) {
      if (!Array.isArray(out[current])) out[current] = [];
      out[current].push(stripQuotes(item[1]));
      continue;
    }

    const kv = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (!kv) continue;
    current = kv[1];
    const value = kv[2].trim();
    out[current] = value === '' ? [] : stripQuotes(value);
  }
  return out;
}

/** Split `---` frontmatter from the body. @param {string} content */
export function splitFrontmatter(content) {
  const normalized = String(content).replace(/\r\n/g, '\n');
  const match = normalized.match(/^---\n([\s\S]*?)\n---\n?/);
  if (!match) return { frontmatter: {}, body: normalized.trim() };
  return { frontmatter: parseFrontmatterLite(match[1]), body: normalized.slice(match[0].length).trim() };
}

/** Normalize `tools:` (comma string or YAML list) into a clean array. */
export function parseTools(value) {
  const list = Array.isArray(value) ? value : String(value ?? '').split(',');
  return list.map((tool) => String(tool).trim()).filter(Boolean);
}

// ─── Agents ───

/**
 * Permission denies implied by an agent's Claude tool whitelist.
 * Only mutating/network capabilities are denied: reads stay available so an
 * agent can still gather evidence even when the source list omits Glob/Grep.
 *
 * @param {string[]} tools
 * @param {1|2} version
 * @returns {string[]}
 */
export function deniedActions(tools, version = 2) {
  const has = (...names) => names.some((name) => tools.includes(name));
  const shell = Number(version) === 1 ? 'bash' : 'shell';
  const denies = [];
  if (!has('Edit', 'Write', 'Patch')) denies.push('edit');
  if (!has('Bash')) denies.push(shell);
  if (!has('WebFetch')) denies.push('webfetch');
  if (!has('WebSearch')) denies.push('websearch');
  return denies;
}

function yamlDescription(text) {
  return `description: ${JSON.stringify(
    String(text ?? '')
      .replace(/\s+/g, ' ')
      .trim(),
  )}`;
}

/**
 * Render a Claude-format `agents/<name>.md` as an OpenCode agent.
 *
 * @param {object} options
 * @param {string} options.name - agent id (file name without `.md`)
 * @param {string} options.content - source agent file
 * @param {1|2} [options.version]
 * @returns {string}
 */
export function renderAgent({ name, content, version = 2 }) {
  const { frontmatter, body } = splitFrontmatter(content);
  const tools = parseTools(frontmatter.tools);
  const denies = deniedActions(tools, version);
  const lines = ['---', `name: ${name}`, yamlDescription(frontmatter.description), 'mode: subagent'];

  if (denies.length > 0) {
    if (Number(version) === 1) {
      lines.push('permission:');
      for (const action of denies) lines.push(`  ${action}: deny`);
    } else {
      lines.push('permissions:');
      for (const action of denies) {
        lines.push(`  - action: ${action}`, '    resource: "*"', '    effect: deny');
      }
    }
  }

  lines.push('---', '');
  return `${lines.join('\n')}${body.trim()}\n`;
}

/**
 * List source agents from `<runeRoot>/agents`.
 *
 * @param {string} runeRoot
 * @returns {Promise<Array<{ name: string, content: string }>>}
 */
export async function readSourceAgents(runeRoot) {
  const dir = path.join(runeRoot, 'agents');
  if (!existsSync(dir)) return [];
  const names = (await readdir(dir)).filter((name) => name.endsWith('.md')).sort();
  return Promise.all(
    names.map(async (name) => ({
      name: name.replace(/\.md$/, ''),
      content: await readFile(path.join(dir, name), 'utf-8'),
    })),
  );
}

// ─── Commands ───

/**
 * Render the `/rune` router command. The source file is a help menu plus the
 * routing rule; `$ARGUMENTS` turns it into a command template.
 *
 * @param {object} options
 * @param {string} options.content - source `commands/rune.md`
 * @returns {string}
 */
export function renderCommand({ content }) {
  const { frontmatter, body } = splitFrontmatter(content);
  const description = frontmatter.description || 'Route a request through the Rune skill mesh';
  return [
    '---',
    yamlDescription(description),
    '---',
    '',
    'Route this Rune request: $ARGUMENTS',
    '',
    'If $ARGUMENTS is empty, show the command menu below. Otherwise read the matching',
    '`rune:<action>` skill and follow its workflow. For an L4 pack command, read the',
    'listed PACK.md and follow the matching workflow.',
    '',
    body.trim(),
    '',
  ].join('\n');
}

/**
 * Read the source router command, if this checkout has one.
 * @param {string} runeRoot
 * @returns {Promise<string|null>}
 */
export async function readSourceCommand(runeRoot) {
  const file = path.join(runeRoot, 'commands', 'rune.md');
  if (!existsSync(file)) return null;
  return readFile(file, 'utf-8');
}

// ─── Plugin ───

function toolMapSource() {
  return [
    'const TOOL_NAMES = {',
    '  bash: "Bash",',
    '  edit: "Edit",',
    '  write: "Write",',
    '  patch: "Edit",',
    '  read: "Read",',
    '  glob: "Glob",',
    '  grep: "Grep",',
    '  webfetch: "WebFetch",',
    '  websearch: "WebSearch",',
    '};',
  ].join('\n');
}

/**
 * The `dispatch` helper shared by both plugin flavours.
 *
 * `RUNE_BIN` points the hooks at a local checkout (useful before a release is
 * published). The file is checked first, so deleting the checkout or removing
 * a branch degrades to the published package instead of breaking every hook.
 */
function dispatchSource() {
  return [
    'let warnedMissingBin = false;',
    '',
    'function dispatch(skill, event) {',
    '  const base = ["hook-dispatch", skill, "--format", "opencode"];',
    '  if (GENTLE) base.push("--gentle");',
    '  // Inside OpenCode, process.execPath is the OpenCode binary (Bun), not Node,',
    '  // so a local checkout needs an explicit Node: RUNE_NODE, else "node" on PATH.',
    '  const local = process.env.RUNE_BIN;',
    '  const useLocal = Boolean(local) && existsSync(local);',
    '  if (local && !useLocal && !warnedMissingBin) {',
    '    warnedMissingBin = true;',
    '    console.warn("[rune] RUNE_BIN=" + local + " does not exist; using npx @rune-kit/rune@" + RUNE_VERSION);',
    '  }',
    '  const command = useLocal ? process.env.RUNE_NODE || "node" : "npx";',
    '  const args = useLocal ? [local, ...base] : ["--yes", "@rune-kit/rune@" + RUNE_VERSION, ...base];',
    '  // npx is a .cmd shim on Windows and needs a shell; a local RUNE_BIN is a .js path.',
    '  const shell = !useLocal && process.platform === "win32";',
    '  const result = spawnSync(command, args, {',
    '    input: JSON.stringify(event),',
    '    encoding: "utf8",',
    '    shell,',
    '    windowsHide: true,',
    '    timeout: 20000,',
    '    maxBuffer: 8 * 1024 * 1024,',
    '  });',
    '  const stdout = (result.stdout || "").trim();',
    '  let payload = null;',
    '  try {',
    '    payload = stdout ? JSON.parse(stdout.split("\\n").filter(Boolean).pop()) : null;',
    '  } catch {',
    '    payload = null;',
    '  }',
    '  const reason = (result.stderr || "").trim() || payload?.reason || payload?.systemMessage || "";',
    '  return { blocked: result.status === 2, reason, status: result.status };',
    '}',
  ].join('\n');
}

function toEventSource() {
  return [
    'function toEvent(hookEventName, event) {',
    '  const input = event?.input || event?.args || {};',
    '  return {',
    '    hook_event_name: hookEventName,',
    '    session_id: event?.sessionID || event?.sessionId || event?.properties?.sessionID,',
    '    tool_name: TOOL_NAMES[String(event?.tool || "").toLowerCase()] || event?.tool,',
    '    tool_input: {',
    '      file_path: input.filePath || input.file_path || input.path,',
    '      command: input.command,',
    '      url: input.url,',
    '      pattern: input.pattern,',
    '      query: input.query,',
    '    },',
    '  };',
    '}',
  ].join('\n');
}

/**
 * OpenCode v2 plugin (`Plugin.define` + `setup(ctx)`).
 *
 * @param {{ runeVersion?: string, preset?: 'strict'|'gentle' }} [options]
 * @returns {string}
 */
export function renderPluginV2({ runeVersion = 'latest', preset = 'gentle' } = {}) {
  return [
    '// Generated by Rune — re-run `rune build` or `rune hooks install` to update.',
    '// Runs preflight/sentinel before a tool call, dependency/quarantine checks',
    '// after one, and the completion gate when a session goes idle.',
    'import { Plugin } from "@opencode/plugin";',
    'import { existsSync } from "node:fs";',
    'import { spawnSync } from "node:child_process";',
    '',
    `const RUNE_VERSION = ${JSON.stringify(String(runeVersion))};`,
    `const GENTLE = ${preset !== 'strict'};`,
    toolMapSource(),
    '',
    dispatchSource(),
    '',
    toEventSource(),
    '',
    'export default Plugin.define({',
    '  id: "rune",',
    '  async setup(ctx) {',
    '    await ctx.tool.hook("execute.before", (event) => {',
    '      const payload = toEvent("PreToolUse", event);',
    '      for (const skill of ["preflight", "sentinel"]) {',
    '        const gate = dispatch(skill, payload);',
    '        if (gate.blocked) throw new Error(gate.reason || "Rune " + skill + " blocked this action");',
    '        if (gate.reason) console.warn("[rune] " + gate.reason);',
    '      }',
    '    });',
    '',
    '    await ctx.tool.hook("execute.after", (event) => {',
    '      const payload = toEvent("PostToolUse", event);',
    '      for (const skill of ["dependency-doctor", "quarantine"]) {',
    '        const gate = dispatch(skill, payload);',
    '        if (gate.reason) console.warn("[rune] " + gate.reason);',
    '      }',
    '    });',
    '',
    '    const controller = new AbortController();',
    '    void (async () => {',
    '      for await (const event of ctx.event.subscribe({ types: ["session.idle"], signal: controller.signal })) {',
    '        const gate = dispatch("completion-gate", {',
    '          hook_event_name: "Stop",',
    '          stop_hook_active: false,',
    '          session_id: event?.properties?.sessionID || event?.sessionID,',
    '        });',
    '        if (gate.reason) console.warn("[rune] " + gate.reason);',
    '      }',
    '    })();',
    '',
    '    return () => controller.abort();',
    '  },',
    '});',
    '',
  ].join('\n');
}

/**
 * OpenCode v1 plugin (exported async function returning hook keys).
 *
 * @param {{ runeVersion?: string, preset?: 'strict'|'gentle' }} [options]
 * @returns {string}
 */
export function renderPluginV1({ runeVersion = 'latest', preset = 'gentle' } = {}) {
  return [
    '// Generated by Rune — re-run `rune build` or `rune hooks install` to update.',
    '// OpenCode 1 plugin API: an async function returning hook handlers.',
    'import { existsSync } from "node:fs";',
    'import { spawnSync } from "node:child_process";',
    '',
    `const RUNE_VERSION = ${JSON.stringify(String(runeVersion))};`,
    `const GENTLE = ${preset !== 'strict'};`,
    toolMapSource(),
    '',
    dispatchSource(),
    '',
    toEventSource(),
    '',
    'export default async () => ({',
    '  "tool.execute.before": async (input, output) => {',
    '    const payload = toEvent("PreToolUse", { tool: input?.tool, input: output?.args });',
    '    for (const skill of ["preflight", "sentinel"]) {',
    '      const gate = dispatch(skill, payload);',
    '      if (gate.blocked) throw new Error(gate.reason || "Rune " + skill + " blocked this action");',
    '    }',
    '  },',
    '  "tool.execute.after": async (input, output) => {',
    '    const payload = toEvent("PostToolUse", { tool: input?.tool, input: output?.args });',
    '    for (const skill of ["dependency-doctor", "quarantine"]) dispatch(skill, payload);',
    '  },',
    '  event: async ({ event }) => {',
    '    if (event?.type !== "session.idle") return;',
    '    const gate = dispatch("completion-gate", { hook_event_name: "Stop", stop_hook_active: false });',
    '    if (gate.reason) console.warn("[rune] " + gate.reason);',
    '  },',
    '});',
    '',
  ].join('\n');
}

/**
 * Render the plugin for the detected OpenCode major.
 * @param {{ version?: 1|2, runeVersion?: string, preset?: string }} [options]
 */
export function renderPlugin({ version = 2, runeVersion = 'latest', preset = 'gentle' } = {}) {
  return Number(version) === 1 ? renderPluginV1({ runeVersion, preset }) : renderPluginV2({ runeVersion, preset });
}

// ─── Rune-owned OpenCode config ───

/** Permission entries Rune appends to the project config. */
export function runePermissions(version = 2) {
  if (Number(version) === 1) return [];
  return [
    { action: 'skill', resource: 'rune-*', effect: 'allow' },
    { action: 'subagent', resource: 'rune-*', effect: 'allow' },
  ];
}

function isRunePermission(rule) {
  return (
    rule &&
    typeof rule === 'object' &&
    (rule.action === 'skill' || rule.action === 'subagent') &&
    typeof rule.resource === 'string' &&
    rule.resource.startsWith('rune-')
  );
}

/** Merge Rune's MCP server + permission entries into an existing config object. */
export function mergeOpencodeConfig(existing, version = 2, serveUrl = OPENCODE_SERVE_URL) {
  const base = existing && typeof existing === 'object' ? existing : {};
  const out = { ...base };

  if (!out.$schema) out.$schema = 'https://opencode.ai/config.json';

  if (Number(version) === 1) {
    const mcp = base.mcp && typeof base.mcp === 'object' ? base.mcp : {};
    out.mcp = {
      ...mcp,
      rune: {
        type: 'remote',
        url: serveUrl,
        enabled: true,
        headers: { Authorization: 'Bearer {env:RUNE_KEY}' },
      },
    };
    return out;
  }

  const mcp = base.mcp && typeof base.mcp === 'object' ? base.mcp : {};
  const servers = mcp.servers && typeof mcp.servers === 'object' ? mcp.servers : {};
  out.mcp = {
    ...mcp,
    servers: {
      ...servers,
      rune: {
        type: 'remote',
        url: serveUrl,
        oauth: false,
        headers: { Authorization: 'Bearer {env:RUNE_KEY}' },
      },
    },
  };

  const permissions = Array.isArray(base.permissions) ? base.permissions.filter((rule) => !isRunePermission(rule)) : [];
  out.permissions = [...permissions, ...runePermissions(version)];
  return out;
}

/** Remove Rune-owned config entries; returns the pruned object. */
export function stripOpencodeConfig(existing, version = 2) {
  if (!existing || typeof existing !== 'object') return null;
  const out = JSON.parse(JSON.stringify(existing));
  if (out.$schema === 'https://opencode.ai/config.json') delete out.$schema;

  if (Number(version) === 1) {
    if (out.mcp && typeof out.mcp === 'object' && 'rune' in out.mcp) {
      delete out.mcp.rune;
      if (Object.keys(out.mcp).length === 0) delete out.mcp;
    }
  } else {
    if (out.mcp?.servers && typeof out.mcp.servers === 'object' && 'rune' in out.mcp.servers) {
      delete out.mcp.servers.rune;
      if (Object.keys(out.mcp.servers).length === 0) delete out.mcp.servers;
      if (out.mcp && Object.keys(out.mcp).length === 0) delete out.mcp;
    }
    if (Array.isArray(out.permissions)) {
      out.permissions = out.permissions.filter((rule) => !isRunePermission(rule));
      if (out.permissions.length === 0) delete out.permissions;
    }
  }

  return Object.keys(out).length > 0 ? out : null;
}

// ─── Project instructions ───

/**
 * Count core skills and extension packs in a Rune source tree. `rune hooks
 * install` and `rune update` regenerate AGENTS.md without build stats, so the
 * block must derive its numbers from the source instead of defaulting to 0.
 * @param {string} runeRoot
 * @returns {Promise<{coreSkillCount: number, packCount: number}>}
 */
export async function sourceCounts(runeRoot) {
  const count = async (dir, marker) => {
    try {
      const entries = await readdir(path.join(runeRoot, dir), { withFileTypes: true });
      let n = 0;
      for (const entry of entries) {
        if (entry.isDirectory() && existsSync(path.join(runeRoot, dir, entry.name, marker))) n++;
      }
      return n;
    } catch {
      return 0;
    }
  };
  return {
    coreSkillCount: await count('skills', 'SKILL.md'),
    packCount: await count('extensions', 'PACK.md'),
  };
}

/**
 * The Rune-managed `AGENTS.md` block for OpenCode builds.
 * @param {object} stats - buildAll() stats snapshot
 */
export function renderAgentsBlock(stats = {}) {
  const skills = stats.coreSkillCount ?? stats.skillCount ?? 0;
  const packs = stats.packCount ?? 0;
  return [
    OPENCODE_AGENTS_START,
    '# Rune — OpenCode integration',
    '',
    `Rune compiles ${skills} core skills${packs ? ` + ${packs} packs` : ''} into this project.`,
    '',
    '## Native surfaces',
    '',
    '- Skills: `.opencode/skills/rune-<name>/SKILL.md` — auto-discovered. Ask for `rune-<name>` or mention `@rune-<name>`.',
    '- Router command: `/rune <skill> <task>` (for example `/rune cook add rate limiting`).',
    '- Subagents: `.opencode/agents/rune-<name>.md` — launch one from the subagent tool or `opencode run --agent rune-<name>`.',
    '- Hooks: `.opencode/plugins/rune/` runs preflight/sentinel before edits, dependency-doctor/quarantine after, and the completion gate on idle.',
    '- MCP: `.opencode/opencode.json` wires `rune serve` at `http://127.0.0.1:8787/mcp` with `RUNE_KEY`.',
    '',
    '## Rules',
    '',
    '- Read the referenced skill before acting; do not improvise a workflow it already defines.',
    '- Read-only subagents (`rune-reviewer`, `rune-sentinel`, `rune-scout`) deny edit and shell; give them evidence, not a task that mutates files.',
    '- Before claiming a task is done, run the project tests/build and show the evidence.',
    '',
    '---',
    '> Rune Skill Mesh — https://github.com/rune-kit/rune',
    OPENCODE_AGENTS_END,
    '',
  ].join('\n');
}

/**
 * Merge the Rune block into an existing AGENTS.md, replacing a previous block
 * and leaving every other line untouched. Returns the block when there is no
 * existing file (or `outputRoot` is unknown).
 *
 * @param {string|null|undefined} outputRoot
 * @param {string} block
 * @returns {Promise<string>}
 */
export async function mergeAgentsMd(outputRoot, block) {
  if (!outputRoot) return block;
  const file = path.join(outputRoot, 'AGENTS.md');
  if (!existsSync(file)) return block;

  const existing = await readFile(file, 'utf-8');
  const start = existing.indexOf(OPENCODE_AGENTS_START);
  const end = existing.indexOf(OPENCODE_AGENTS_END);
  if (start !== -1 && end > start) {
    // The block already ends with a newline; normalise whatever follows so
    // repeated builds are byte-identical instead of accruing blank lines.
    const tail = existing.slice(end + OPENCODE_AGENTS_END.length);
    const rest = tail.replace(/^\s*\n/, '');
    return `${existing.slice(0, start)}${block}${rest ? `\n\n${rest}` : ''}`;
  }
  return `${existing.trimEnd()}\n\n${block}`;
}

/** Read `<outputRoot>/.opencode/opencode.json`, or null when absent/invalid. */
export async function readOpencodeConfig(outputRoot) {
  if (!outputRoot) return null;
  const file = path.join(outputRoot, OPENCODE_CONFIG_PATH);
  if (!existsSync(file)) return null;
  try {
    const parsed = JSON.parse(await readFile(file, 'utf-8'));
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    // Never clobber a config we cannot understand.
    return undefined;
  }
}

/**
 * Build every OpenCode extra file for one build.
 *
 * @param {object} options
 * @param {string} options.runeRoot
 * @param {string} [options.outputRoot]
 * @param {object} [options.stats]
 * @param {1|2|string|number} [options.version]
 * @param {string} [options.preset]
 * @param {string} [options.serveUrl]
 * @returns {Promise<Array<{ path: string, content: string }>>}
 */
export async function generateOpenCodeFiles({
  runeRoot,
  outputRoot,
  stats = {},
  version = 2,
  preset = 'gentle',
  serveUrl = OPENCODE_SERVE_URL,
}) {
  const layout = opencodePaths(version);
  const runeVersion = await readRuneVersion(runeRoot);
  const files = [];

  for (const agent of await readSourceAgents(runeRoot)) {
    files.push({
      path: `${layout.agentsDir}/rune-${agent.name}.md`,
      content: renderAgent({ name: `rune-${agent.name}`, content: agent.content, version: layout.version }),
    });
  }

  const command = await readSourceCommand(runeRoot);
  if (command) {
    files.push({ path: `${layout.commandsDir}/rune.md`, content: renderCommand({ content: command }) });
  }

  if (preset !== 'off') {
    files.push({
      path: layout.pluginPath,
      content: renderPlugin({ version: layout.version, runeVersion, preset }),
    });
  }

  const existing = await readOpencodeConfig(outputRoot);
  if (existing !== undefined) {
    const merged = mergeOpencodeConfig(existing, layout.version, serveUrl);
    files.push({ path: OPENCODE_CONFIG_PATH, content: `${JSON.stringify(merged, null, 2)}\n` });
  }

  files.push({
    path: 'AGENTS.md',
    content: await mergeAgentsMd(outputRoot, renderAgentsBlock({ ...(await sourceCounts(runeRoot)), ...stats })),
  });
  return files;
}

/** Read the Rune version from `<runeRoot>/package.json`, falling back to `latest`. */
async function readRuneVersion(runeRoot) {
  try {
    const pkg = JSON.parse(await readFile(path.join(runeRoot, 'package.json'), 'utf-8'));
    return typeof pkg.version === 'string' ? pkg.version : 'latest';
  } catch {
    return 'latest';
  }
}
