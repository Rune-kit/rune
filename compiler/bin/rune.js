#!/usr/bin/env node

/**
 * Rune CLI
 *
 * Commands:
 *   rune init    — Interactive setup for a new project
 *   rune build   — Compile skills for the configured platform
 *   rune doctor  — Validate compiled output + mesh integrity (--mesh for mesh only)
 *   rune status  — Project dashboard (neofetch-style)
 *   rune visualize — Interactive mesh graph
 *   rune console — Business Console launcher (Business tier)
 */

import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { getAdapter, listPlatforms } from '../adapters/index.js';
import { getAllAnalytics } from '../analytics.js';
import { BUSINESS_PRICE } from '../commands/console.js';
import { dispatchHook } from '../commands/hook-dispatch.js';
import { checkHookDrift, formatHookDriftResult } from '../commands/hooks/drift.js';
import { installHooks, resolveHookTarget } from '../commands/hooks/install.js';
import { hookStatus } from '../commands/hooks/status.js';
import { uninstallHooks } from '../commands/hooks/uninstall.js';
import { formatSetupResult, runSetup } from '../commands/setup.js';
import { formatUpdateResult, runUpdate } from '../commands/update.js';
import { runVerify } from '../commands/verify.js';
import { generateComprehensionHTML } from '../comprehension.js';
import { generateDashboardHTML } from '../dashboard.js';
import {
  checkMeshIntegrity,
  doctorToJson,
  formatDoctorResults,
  formatMeshResults,
  meshToJson,
  runDoctor,
} from '../doctor.js';
import { buildAll } from '../emitter.js';
import { assembleGovernance } from '../governance-collector.js';
import { createManifest, MANIFEST_FILE, writeManifest } from '../lib/build-manifest.js';
import { routeCapabilities } from '../lib/capability-route.js';
import { formatConfigExplain, getPath, migrateConfig, resolveConfig } from '../lib/config.js';
import { resolveOpenCodeVersion } from '../lib/opencode-version.js';
import { reproduceBuild, verifyOutputAgainstManifest } from '../lib/reproduce.js';
import { maybeShowWhatsNew, printWhatsNew } from '../lib/whats-new.js';
import { collectStats, renderStatus, renderStatusJson } from '../status.js';
import { collectGraphData, generateMeshHTML } from '../visualizer.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const RUNE_ROOT = path.resolve(__dirname, '../..');

const CONFIG_FILE = 'rune.config.json';

// ─── Helpers ───

function log(msg) {
  console.log(msg);
}
function logStep(icon, msg) {
  console.log(`  ${icon} ${msg}`);
}

async function readConfig(projectRoot) {
  const configPath = path.join(projectRoot, CONFIG_FILE);
  if (!existsSync(configPath)) return null;
  return JSON.parse(await readFile(configPath, 'utf-8'));
}

/**
 * Resolve config from every source (file → env → CLI) and print any warnings
 * once. Commands that build or validate use this; `readConfig` stays for paths
 * that only need the raw file.
 */
async function loadProjectConfig(projectRoot, args = {}) {
  return resolveConfig({ projectRoot, args });
}

/** Version of the package in `dir`, or null when there is no package.json. */
async function readPackageVersion(dir) {
  try {
    const pkg = JSON.parse(await readFile(path.join(dir, 'package.json'), 'utf-8'));
    return typeof pkg.version === 'string' ? pkg.version : null;
  } catch {
    return null;
  }
}

/**
 * Tier versions for the manifest. Tier sources point at `<tier>/extensions`, so
 * the package.json sits one level up; fall back to the directory itself.
 */
async function tierVersions(tierSources) {
  const versions = {};
  for (const [tier, dir] of Object.entries(tierSources)) {
    const version = (await readPackageVersion(path.dirname(dir))) ?? (await readPackageVersion(dir));
    versions[tier] = { version };
  }
  return versions;
}

async function writeConfig(projectRoot, config) {
  const configPath = path.join(projectRoot, CONFIG_FILE);
  await writeFile(configPath, `${JSON.stringify(config, null, 2)}\n`, 'utf-8');
}

function detectPlatform(projectRoot) {
  if (existsSync(path.join(projectRoot, '.claude-plugin'))) return 'claude';
  if (existsSync(path.join(projectRoot, '.cursor'))) return 'cursor';
  if (existsSync(path.join(projectRoot, '.windsurf'))) return 'windsurf';
  if (existsSync(path.join(projectRoot, '.codex'))) return 'codex';
  if (existsSync(path.join(projectRoot, '.agents', 'skills'))) return 'codex';
  if (existsSync(path.join(projectRoot, '.antigravity'))) return 'antigravity';
  if (existsSync(path.join(projectRoot, '.openclaw'))) return 'openclaw';
  if (existsSync(path.join(projectRoot, '.opencode'))) return 'opencode';
  if (existsSync(path.join(projectRoot, '.grok'))) return 'grok';
  if (existsSync(path.join(projectRoot, '.cline'))) return 'cline';
  return null;
}

async function prompt(question) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer.trim());
    });
  });
}

/**
 * Resolve tier source paths from config.
 * Paths can be absolute or relative to projectRoot.
 *
 * Config format:
 *   "tiers": { "pro": "../Pro/extensions", "business": "../Business/extensions" }
 *
 * @param {Object} tiers - tier config object
 * @param {string} projectRoot - base for relative paths
 * @returns {Object} resolved { pro?: string, business?: string }
 */
function resolveTierSources(tiers, projectRoot) {
  if (!tiers) return {};
  const resolved = {};
  for (const tier of ['pro', 'business']) {
    if (tiers[tier]) {
      resolved[tier] = path.resolve(projectRoot, tiers[tier]);
    }
  }
  return resolved;
}

// ─── Commands ───

async function cmdInit(projectRoot, args) {
  log('');
  log('  ╭──────────────────────────────────────────╮');
  log('  │  Rune — Less skills. Deeper connections.  │');
  log('  ╰──────────────────────────────────────────╯');
  log('');

  // Platform detection / selection
  let platform = args.platform || detectPlatform(projectRoot);

  if (platform) {
    logStep('→', `Detected: ${platform}`);
  } else {
    log(`  Available platforms: ${listPlatforms().join(', ')}`);
    const answer = await prompt('  ? Select platform: ');
    platform = answer.toLowerCase();
    if (!listPlatforms().includes(platform)) {
      platform = 'generic';
      logStep('→', `Unknown platform, using generic adapter`);
    }
  }

  if (platform === 'claude') {
    logStep('✓', 'Claude Code detected — Rune works as a native plugin. No compilation needed.');
    log('');
    return;
  }

  // Extension pack selection
  const extensions = args.extensions ? args.extensions.split(',') : null; // null = all

  // Build config
  const config = {
    $schema: 'https://rune-kit.github.io/rune/config-schema.json',
    version: 1,
    platform,
    source: '@rune-kit/rune',
    skills: {
      disabled: args.disable ? args.disable.split(',') : [],
    },
    extensions: {
      enabled: extensions,
    },
    output: {
      index: true,
      manifest: true,
    },
  };

  await writeConfig(projectRoot, config);
  logStep('✓', 'Created rune.config.json');

  // Auto-build
  const adapter = getAdapter(platform);
  const tierSources = resolveTierSources(config.tiers, projectRoot);
  const opencodeVersion =
    platform === 'opencode' ? resolveOpenCodeVersion({ flag: args['opencode-version'] }) : undefined;
  const stats = await buildAll({
    runeRoot: RUNE_ROOT,
    outputRoot: projectRoot,
    adapter,
    disabledSkills: config.skills.disabled,
    enabledPacks: config.extensions.enabled,
    tierSources,
    opencodeVersion,
  });

  logStep('✓', `Built ${stats.skillCount} skills + ${stats.packCount} extensions to ${adapter.outputDir}/`);

  // First build is also the first fingerprint.
  const manifest = await createManifest({
    runeRoot: RUNE_ROOT,
    outputRoot: projectRoot,
    adapter,
    stats,
    config,
    tiers: await tierVersions(tierSources),
    externalFiles: stats.externalFiles ?? [],
    platformVersion: opencodeVersion,
  });
  await writeManifest(path.join(projectRoot, MANIFEST_FILE), manifest);

  if (stats.errors.length > 0) {
    for (const err of stats.errors) {
      logStep('✗', `Error: ${err.file} — ${err.error}`);
    }
  }

  log('');
  log('  Next steps:');
  log('    1. /rune onboard       Generate project context (CLAUDE.md + .rune/)');
  log('    2. /rune cook "..."    Build a feature (full TDD cycle)');
  log(`    3. /rune help          See all ${stats.coreSkillCount ?? stats.skillCount} core skills`);
  log('');
}

async function cmdBuild(projectRoot, args) {
  const loaded = await loadProjectConfig(projectRoot, args);
  const config = loaded.config;
  for (const warning of loaded.warnings) logStep('!', warning);

  const runeRoot = config.source === '@rune-kit/rune' ? RUNE_ROOT : config.source || RUNE_ROOT;
  const tierSources = resolveTierSources(config.tiers, projectRoot);

  // --reproduce verifies a manifest by rebuilding in a temp dir; it never
  // touches the project's own output and does not need a configured platform
  // (the manifest records the one it was built with).
  if (typeof args.reproduce === 'string') {
    log('');
    log(`  [reproduce] Rebuilding from ${args.reproduce}...`);
    const { code, report } = await reproduceBuild({
      runeRoot,
      manifestPath: path.resolve(projectRoot, args.reproduce),
      getAdapter,
      tierSources,
      tiers: await tierVersions(tierSources),
    });
    log(report);
    log('');
    if (code) process.exit(code);
    return;
  }

  const platform = config.platform;
  if (!platform) {
    log('  ✗ No platform configured. Run `rune init` first.');
    process.exit(1);
  }

  if (platform === 'claude') {
    log('  Claude Code uses source SKILL.md files directly. No compilation needed.');
    return;
  }

  const adapter = getAdapter(platform);
  const outputRoot = typeof args.output === 'string' ? args.output : projectRoot;
  const disabledSkills = config.skills?.disabled || [];
  const enabledPacks = config.extensions?.enabled ?? null;
  const opencodeVersion =
    platform === 'opencode' ? resolveOpenCodeVersion({ flag: args['opencode-version'] }) : undefined;

  log('');
  log(`  [parse]     Discovering skills...`);

  const stats = await buildAll({
    runeRoot,
    outputRoot,
    adapter,
    disabledSkills,
    enabledPacks,
    tierSources,
    emitIndex: config.output?.index !== false,
    opencodeVersion,
  });

  log(`  [transform] Platform: ${stats.platform}`);
  log(`  [transform] Resolved ${stats.crossRefsResolved} cross-references`);
  log(`  [transform] Resolved ${stats.toolRefsResolved} tool-name references`);
  log(`  [emit]      ${stats.skillCount} skills + ${stats.packCount} extensions`);

  if (stats.tierOverrides?.length > 0) {
    log(`  [tier]      ${stats.tierOverrides.length} pack(s) resolved from higher tiers:`);
    for (const override of stats.tierOverrides) {
      log(`              → ${override.pack} (${override.tier})`);
    }
  }

  if (stats.skipped.length > 0) {
    log(`  [skip]      ${stats.skipped.length} disabled: ${stats.skipped.join(', ')}`);
  }

  if (stats.errors.length > 0) {
    for (const err of stats.errors) {
      log(`  [error]     ${err.file}: ${err.error}`);
    }
  }

  // Build manifest — the fingerprint every later check compares against.
  const manifestOff = args['no-manifest'] === true || args.manifest === false || config.output?.manifest === false;
  if (manifestOff) {
    log('  [manifest]  skipped (--no-manifest)');
  } else {
    const manifestPath =
      typeof args.manifest === 'string'
        ? path.resolve(projectRoot, args.manifest)
        : path.join(outputRoot, MANIFEST_FILE);
    const manifest = await createManifest({
      runeRoot,
      outputRoot,
      adapter,
      stats,
      config,
      tiers: await tierVersions(tierSources),
      externalFiles: stats.externalFiles ?? [],
      platformVersion: opencodeVersion,
    });
    await writeManifest(manifestPath, manifest);
    const displayPath = path.relative(projectRoot, manifestPath).replaceAll('\\', '/');
    log(
      `  [manifest]  ${displayPath} — ${Object.keys(manifest.files).length} files hashed, rune v${manifest.rune.version}`,
    );
  }

  log('');
  log(`  ✓ Built ${stats.files.length} files to ${adapter.outputDir}/`);
  log('');
}

async function cmdDoctor(projectRoot, args) {
  const json = Boolean(args.json);
  const loaded = await loadProjectConfig(projectRoot, args);
  const config = loaded.config;

  // --hooks flag: run hook drift report only (reporter, exit 0 always)
  if (args.hooks) {
    const driftResult = await checkHookDrift(projectRoot);
    if (json) {
      log(JSON.stringify({ healthy: driftResult.findings.length === 0, hooks: driftResult }, null, 2));
      return;
    }
    log('');
    log(formatHookDriftResult(driftResult));
    return;
  }

  // --mesh flag: run mesh integrity check only
  if (args.mesh) {
    const meshResults = await checkMeshIntegrity(RUNE_ROOT);
    if (json) {
      log(JSON.stringify(meshToJson(meshResults), null, 2));
    } else {
      log('');
      log(formatMeshResults(meshResults));
    }
    if (meshResults.errors.length > 0 || (args.strict && meshResults.warnings.length > 0)) {
      process.exitCode = 1;
    }
    return;
  }

  if (!loaded.exists) {
    // No config = CI or fresh clone. Run source-only checks (split packs).
    const results = await runDoctor({
      outputRoot: projectRoot,
      adapter: getAdapter('claude'),
      config: {},
      runeRoot: RUNE_ROOT,
    });

    // Also run mesh check in source-only mode
    const meshResults = await checkMeshIntegrity(RUNE_ROOT);
    if (json) {
      log(JSON.stringify(doctorToJson(results, { mesh: meshResults }), null, 2));
    } else {
      log('');
      log('  ℹ No rune.config.json found — running source-only checks.');
      log(formatDoctorResults(results));
      log('');
      log(formatMeshResults(meshResults));
    }

    if (!results.healthy) process.exitCode = 1;
    return;
  }

  const platform = config.platform;
  const adapter = getAdapter(platform);
  const runeRoot = config.source === '@rune-kit/rune' ? RUNE_ROOT : config.source || RUNE_ROOT;

  const results = await runDoctor({
    outputRoot: projectRoot,
    adapter,
    config,
    runeRoot,
  });

  // Config provenance check — unknown keys are silently ignored by the
  // compiler, which is exactly why they need to be reported here.
  const configIssues = [...loaded.warnings];
  if (loaded.exists) {
    const migration = migrateConfig(loaded.raw);
    if (migration.error) configIssues.push(migration.error);
    else if (migration.changes.length > 0) {
      configIssues.push(`config format is behind — run \`rune config migrate --write\``);
    }
  }

  if (configIssues.length > 0) {
    results.checks.push({ name: 'Config keys', status: 'warn', detail: `${configIssues.length} issue(s)` });
    results.warnings.push(...configIssues);
  } else {
    results.checks.push({ name: 'Config keys', status: 'pass' });
  }

  // Also run mesh check
  const meshResults = await checkMeshIntegrity(runeRoot);

  let against = null;
  if (typeof args.against === 'string') {
    against = await verifyOutputAgainstManifest({
      outputRoot: projectRoot,
      adapter,
      manifestPath: path.resolve(projectRoot, args.against),
      config,
      pathBase: projectRoot,
    });
  }

  if (json) {
    const doc = doctorToJson(results, { mesh: meshResults });
    if (against) doc.against = against;
    log(JSON.stringify(doc, null, 2));
  } else {
    log(formatDoctorResults(results));
    log('');
    log(formatMeshResults(meshResults));
    if (against) {
      log('');
      log(against.report);
    }
  }

  if (against?.code) {
    process.exitCode = against.code;
    return;
  }
  if (!results.healthy) process.exitCode = 1;
}

/** `rune route` — capability-based model role routing (advisory). */
function cmdRoute(args) {
  const list = (v) =>
    typeof v === 'string'
      ? v
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : [];
  let result;
  try {
    result = routeCapabilities({
      requires: list(args.requires),
      available: typeof args.available === 'string' ? list(args.available) : undefined,
      preferLocal: Boolean(args['prefer-local']),
    });
  } catch (err) {
    if (args.json) log(JSON.stringify({ ok: false, reason: err.message }, null, 2));
    else log(`  ✗ ${err.message}`);
    process.exitCode = 1;
    return;
  }
  if (args.json) {
    log(JSON.stringify(result, null, 2));
  } else if (!result.ok) {
    log(`  ✗ ${result.reason}`);
    if (result.closest) log(`    closest: ${result.closest.role} (missing: ${result.closest.missing.join(', ')})`);
  } else {
    for (const r of result.routes) {
      log(`  ${r.role.padEnd(12)} ${r.model.padEnd(14)} ${r.disclosure.padEnd(6)} weight ${r.weight}`);
    }
  }
  if (!result.ok) process.exitCode = 1;
}

async function cmdConfig(projectRoot, args, subcommand, positional = []) {
  const loaded = await loadProjectConfig(projectRoot, args);

  switch (subcommand ?? 'explain') {
    case 'explain': {
      log('');
      log(formatConfigExplain(loaded, args.key ?? positional[2]));
      log('');
      break;
    }
    case 'get': {
      const key = args.key ?? positional[2];
      if (!key) {
        log('  ✗ Usage: rune config get <key>   (e.g. rune config get platform)');
        process.exit(1);
      }
      const value = getPath(loaded.config, key);
      if (value === undefined) {
        log(`  ✗ Unknown config key: ${key}`);
        process.exit(1);
      }
      log(typeof value === 'object' ? JSON.stringify(value) : String(value));
      break;
    }
    case 'path': {
      log(loaded.exists ? loaded.filePath : `${loaded.filePath} (not found — defaults only)`);
      break;
    }
    case 'check': {
      const migration = migrateConfig(loaded.raw);
      const problems = [...loaded.warnings];
      if (migration.error) problems.push(migration.error);

      log('');
      if (problems.length === 0) {
        log(`  ✓ Config OK — ${loaded.exists ? loaded.filePath : 'defaults only'}`);
      } else {
        for (const problem of problems) log(`  ⚠ ${problem}`);
        log('');
        log(`  ! ${problems.length} config issue(s)`);
      }
      log('');
      if (problems.length > 0) process.exit(1);
      break;
    }
    case 'migrate': {
      log('');
      if (!loaded.exists) {
        log('  ℹ No rune.config.json — nothing to migrate. Run `rune init` first.');
        log('');
        break;
      }
      const migration = migrateConfig(loaded.raw);
      if (migration.error) {
        log(`  ✗ ${migration.error}`);
        log('');
        process.exit(1);
      }
      if (migration.changes.length === 0) {
        log(`  ✓ Config is already at version ${migration.toVersion}`);
        log('');
        break;
      }
      for (const change of migration.changes) log(`  → ${change}`);
      if (args.write) {
        await writeConfig(projectRoot, migration.config);
        log(`  ✓ Wrote ${CONFIG_FILE}`);
      } else {
        log('');
        log('  Re-run with --write to apply.');
      }
      log('');
      break;
    }
    default:
      log(`  ✗ Unknown config command: ${subcommand}. Use explain | get | path | check | migrate.`);
      process.exit(1);
  }
}

async function cmdSetup(projectRoot, args) {
  log('');
  log('  Rune Setup Wizard');
  log('  ──────────────────');
  log(`  Free version:    ${await readVersion()} (cached)`);

  // Print detected tiers banner
  const { detectTiers } = await import('../commands/setup.js');
  const detected = detectTiers(projectRoot);
  if (detected.pro) {
    log(`  Pro detected:    ${detected.pro.source} (v${detected.pro.version})`);
  } else {
    log('  Pro:             not detected');
  }
  if (detected.business) {
    log(`  Business:        ${detected.business.source} (v${detected.business.version})`);
  } else {
    log('  Business:        not detected');
  }

  try {
    const result = await runSetup({ projectRoot, runeRoot: RUNE_ROOT, args });
    log(formatSetupResult(result));
  } catch (err) {
    log('');
    log(`  ✗ Setup failed: ${err.message}`);
    process.exit(1);
  }
}

async function cmdUpdate(projectRoot, args) {
  try {
    const result = await runUpdate({ projectRoot, runeRoot: RUNE_ROOT, args });
    log(formatUpdateResult(result));
    if (!result.ok) process.exit(1);
  } catch (err) {
    log('');
    log(`  ✗ Update failed: ${err.message}`);
    process.exit(1);
  }
}

async function readVersion() {
  try {
    const pkg = JSON.parse(await readFile(path.join(RUNE_ROOT, 'package.json'), 'utf-8'));
    return pkg.version;
  } catch {
    return 'unknown';
  }
}

async function cmdStatus(projectRoot, args) {
  const config = await readConfig(projectRoot);
  const tierSources = resolveTierSources(config?.tiers, projectRoot);
  const runeRoot =
    config?.source === '@rune-kit/rune'
      ? RUNE_ROOT
      : config?.source
        ? path.resolve(projectRoot, config.source)
        : RUNE_ROOT;
  const platform = config?.platform || detectPlatform(projectRoot) || '';

  const pkg = JSON.parse(await readFile(path.join(RUNE_ROOT, 'package.json'), 'utf-8'));
  const projectName = path.basename(projectRoot);

  const stats = await collectStats(runeRoot, tierSources);

  if (args.json) {
    log(renderStatusJson(stats, { version: pkg.version, platform, projectName }));
  } else {
    log('');
    log(renderStatus(stats, { version: pkg.version, platform, projectName }));
    log('');
  }
}

async function cmdVisualize(projectRoot, args) {
  const config = await readConfig(projectRoot);
  const tierSources = resolveTierSources(config?.tiers, projectRoot);
  const runeRoot =
    config?.source === '@rune-kit/rune'
      ? RUNE_ROOT
      : config?.source
        ? path.resolve(projectRoot, config.source)
        : RUNE_ROOT;

  logStep('◎', 'Collecting mesh data...');
  const graphData = await collectGraphData(runeRoot, tierSources);

  logStep(
    '◎',
    `Found ${graphData.stats.nodeCount} nodes, ${graphData.stats.edgeCount} edges, ${graphData.stats.signalCount} signals`,
  );

  const html = generateMeshHTML(graphData);

  const runeDir = path.join(projectRoot, '.rune');
  if (!existsSync(runeDir)) {
    const { mkdir: mkdirFs } = await import('node:fs/promises');
    await mkdirFs(runeDir, { recursive: true });
  }

  const outputPath = args.output ? path.resolve(projectRoot, args.output) : path.join(runeDir, 'mesh.html');

  const { writeFile: writeFileFs } = await import('node:fs/promises');
  await writeFileFs(outputPath, html, 'utf-8');
  logStep('✓', `Mesh visualization written to ${path.relative(projectRoot, outputPath)}`);

  if (args.json) {
    log(JSON.stringify(graphData, null, 2));
  } else {
    // Try to open in browser
    try {
      const { exec } = await import('node:child_process');
      const cmd =
        process.platform === 'win32'
          ? `start "" "${outputPath}"`
          : process.platform === 'darwin'
            ? `open "${outputPath}"`
            : `xdg-open "${outputPath}"`;
      exec(cmd, { windowsHide: true });
    } catch {
      /* ignore if browser open fails */
    }
  }
}

async function cmdAnalytics(projectRoot, args) {
  // Business tier gating
  const config = await readConfig(projectRoot);
  const businessPacks = ['business-finance', 'business-legal', 'business-hr', 'business-enterprise-search'];
  const hasBusiness =
    config?.tiers?.business || businessPacks.some((p) => existsSync(path.join(projectRoot, 'extensions', p)));
  if (!hasBusiness && !args.dev) {
    log('');
    log('  ⬢ Rune Analytics — Business tier exclusive');
    log('');
    log(`  Analytics dashboard requires Rune Business (${BUSINESS_PRICE}).`);
    log('  Includes: finance, legal, HR, enterprise-search packs + analytics.');
    log('');
    log('  Upgrade: https://github.com/sponsors/rune-kit');
    log('');
    return;
  }

  const days = Number.isFinite(parseInt(args.days, 10)) ? parseInt(args.days, 10) : 30;

  logStep('◎', `Querying metrics (${days > 0 ? `${days} days` : 'all time'})...`);
  const data = await getAllAnalytics(projectRoot, days);

  if (args.json) {
    log(JSON.stringify(data, null, 2));
    return;
  }

  logStep('◎', `${data.overview.total_sessions} sessions, ${data.overview.total_skill_invocations} skill invocations`);

  const html = generateDashboardHTML(data);

  const runeDir = path.join(projectRoot, '.rune');
  if (!existsSync(runeDir)) {
    const { mkdir: mkdirFs } = await import('node:fs/promises');
    await mkdirFs(runeDir, { recursive: true });
  }

  const outputPath = args.output ? path.resolve(projectRoot, args.output) : path.join(runeDir, 'analytics.html');

  const { writeFile: writeFileFs } = await import('node:fs/promises');
  await writeFileFs(outputPath, html, 'utf-8');
  logStep('✓', `Dashboard written to ${path.relative(projectRoot, outputPath)}`);

  // Open in browser
  try {
    const { exec } = await import('node:child_process');
    const cmd =
      process.platform === 'win32'
        ? `start "" "${outputPath}"`
        : process.platform === 'darwin'
          ? `open "${outputPath}"`
          : `xdg-open "${outputPath}"`;
    exec(cmd, { windowsHide: true });
  } catch {
    /* ignore if browser open fails */
  }
}

// ─── Dashboard Command (Comprehension) ───
// Access control: intentionally open-to-all for MVP. Tier-gating (e.g. Business-only)
// is deferred to Phase 5 of the dashboard plan — see docs/VISION.md.
// Mesh fallback: collectGraphData(projectRoot) returns empty for non-Rune projects by
// design; the Understand tab prefers the project's own comprehension.json over the
// Rune mesh, so external projects see an empty graph until they run rune onboard.

async function cmdDashboard(projectRoot, args) {
  const runeDir = path.join(projectRoot, '.rune');
  const days = Number.isFinite(parseInt(args.days, 10)) ? parseInt(args.days, 10) : 30;

  logStep('◎', 'Assembling dashboard data...');

  // ── Tier detection (reuse existing detectTiers from setup.js) ──
  // Mirrors the pattern used by cmdHooks (line ~317). detectTiers checks:
  //   1. $RUNE_PRO_ROOT / $RUNE_BUSINESS_ROOT env vars
  //   2. sibling monorepo paths (../Pro, ../Business)
  //   3. Well-known developer paths (D:/Project/Rune/Pro etc.)
  // Dashboard generation is always open (no CLI gate) — tier only affects
  // WHICH panels render real data vs honest upsell inside the HTML.
  const { detectTiers } = await import('../commands/setup.js');
  const detectedTiers = detectTiers(projectRoot);
  const hasPro = detectedTiers.pro !== null;
  const hasBusiness = detectedTiers.business !== null;
  const tier = hasBusiness ? 'business' : hasPro ? 'pro' : 'free';
  logStep(
    '◎',
    `Tier: ${tier}${hasPro && !hasBusiness ? ' (Pro detected)' : ''}${hasBusiness ? ' (Business detected)' : ''}`,
  );

  // 1. comprehension.json (optional — onboard/autopsy writes this)
  let comprehensionData = {};
  const comprehensionPath = path.join(runeDir, 'comprehension.json');
  try {
    if (existsSync(comprehensionPath)) {
      comprehensionData = JSON.parse(await readFile(comprehensionPath, 'utf-8'));
      logStep('✓', 'comprehension.json loaded');
    } else {
      logStep('·', 'comprehension.json not found — run rune onboard or rune autopsy to generate it');
    }
  } catch {
    logStep('·', 'comprehension.json unreadable — skipping');
  }

  // 2. Governance (assembleGovernance collects from metrics + mesh + Business packs)
  let governanceData = { gates: [], signals: [], compliance: [], decisions: [] };
  try {
    governanceData = await assembleGovernance(projectRoot, days);
    logStep('✓', `Governance: ${governanceData.gates.length} gates, ${governanceData.compliance.length} obligations`);
  } catch {
    logStep('·', 'Governance collection failed — using empty defaults');
  }

  // 3. Analytics
  let analyticsData = {};
  try {
    analyticsData = await getAllAnalytics(projectRoot, days);
    logStep('✓', `Analytics: ${analyticsData.overview?.total_sessions ?? 0} sessions`);
  } catch {
    logStep('·', 'Analytics collection failed — using empty defaults');
  }

  // 4. Mesh graph data
  let meshData = { nodes: [], edges: [] };
  try {
    const graphResult = await collectGraphData(projectRoot);
    // collectGraphData returns { nodes, edges, signalEdges, ... }
    meshData = { nodes: graphResult.nodes || [], edges: graphResult.edges || [] };
    logStep('✓', `Mesh: ${meshData.nodes.length} nodes, ${meshData.edges.length} edges`);
  } catch {
    logStep('·', 'Mesh graph collection failed — using empty defaults');
  }

  // 5. Dashboard profile (optional — persona + pinnedConcerns persisted by UI)
  let profileData = null;
  const profilePath = path.join(runeDir, 'dashboard-profile.json');
  try {
    if (existsSync(profilePath)) {
      profileData = JSON.parse(await readFile(profilePath, 'utf-8'));
      logStep('✓', `Dashboard profile loaded (persona: ${profileData.persona || 'exec'})`);
    }
  } catch {
    logStep('·', 'dashboard-profile.json unreadable — using defaults');
  }

  // Merge into one data object
  const data = {
    // From comprehension.json
    project: comprehensionData.project || '',
    generated_at: comprehensionData.generated_at || new Date().toISOString(),
    health_score: comprehensionData.health_score ?? null,
    modules: comprehensionData.modules || [],
    edges: comprehensionData.edges || [],
    layers: comprehensionData.layers || [],
    domains: comprehensionData.domains || [],
    // From governance
    gates: governanceData.gates || [],
    signals: governanceData.signals || [],
    compliance: governanceData.compliance || [],
    decisions: governanceData.decisions || [],
    window_days: days,
    // From analytics — getSkillFrequency returns { skill, sessions_count }; renderMeasure
    // reads .count, so we normalise here to avoid NaN bars.
    overview: analyticsData.overview || {},
    skillFrequency: (analyticsData.skillFrequency || []).map((s) => ({
      skill: s.skill,
      count: s.count ?? s.sessions_count ?? 0,
    })),
    modelDistribution: analyticsData.modelDistribution || [],
    // Phase 5a additions — Measure tab enrichment
    skillHeatmap: analyticsData.skillHeatmap || { heatmap: [], dates: [], maxCount: 1 },
    sessionTimeline: analyticsData.sessionTimeline || [],
    skillChains: analyticsData.skillChains || [],
    // Mesh (for Understand tab fallback when no comprehension.json)
    skillMesh: meshData,
    // Profile (persona + pinnedConcerns) — seeds initial UI state
    profile: profileData,
    // Phase 5b — tier gating
    // tier: 'free' | 'pro' | 'business'
    // hasPro / hasBusiness: booleans used by the renderer to decide which panels to show.
    // Free → Govern shows honest upsell (no real compliance/ledger panels).
    // Pro  → unlocks My Lens persona option.
    // Business → Govern fully unlocked (existing scorecard/ledger/compliance/persona/provenance).
    tier,
    hasPro,
    hasBusiness,
  };

  const html = generateComprehensionHTML(data);

  // Ensure .rune/ exists
  if (!existsSync(runeDir)) {
    const { mkdir: mkdirFs } = await import('node:fs/promises');
    await mkdirFs(runeDir, { recursive: true });
  }

  const outputPath = args.output ? path.resolve(projectRoot, args.output) : path.join(runeDir, 'comprehension.html');

  const { writeFile: writeFileFs } = await import('node:fs/promises');
  await writeFileFs(outputPath, html, 'utf-8');
  logStep('✓', `Dashboard written to ${path.relative(projectRoot, outputPath)}`);

  // Open in browser (mirror analytics command pattern)
  try {
    const { exec } = await import('node:child_process');
    const cmd =
      process.platform === 'win32'
        ? `start "" "${outputPath}"`
        : process.platform === 'darwin'
          ? `open "${outputPath}"`
          : `xdg-open "${outputPath}"`;
    exec(cmd, { windowsHide: true });
  } catch {
    /* ignore if browser open fails */
  }
}

// ─── Hook Commands ───

async function cmdHooks(projectRoot, args, subcommand) {
  if (!subcommand) {
    log('');
    log('  rune hooks — Auto-discipline entry point for AI IDEs');
    log('');
    log('  Subcommands:');
    log('    install [--preset strict|gentle|off] [--platform <name>|all] [--tier pro|business]');
    log('                                                                   Wire Rune hooks / rules / workflows');
    log(
      '    uninstall [--platform <name>|all] [--global]                   Remove Rune-managed entries (keeps user entries)',
    );
    log(
      '    status [--platform <name>|all] [--tier pro|business] [--global] Show active preset, wired skills, tier coverage',
    );
    log('');
    log('  Platforms: claude, codex, cursor, windsurf, antigravity, grok, gemini, opencode (auto-detected if omitted)');
    log('  Tiers: pro, business — requires $RUNE_PRO_ROOT / $RUNE_BUSINESS_ROOT env var or monorepo sibling.');
    log('  Options:');
    log('    --dry    Preview changes without writing');
    log('    --global Target the user-level config of --platform (default: claude)');
    log('    --tier <name>[,<name>]  Overlay tier manifest(s) — pass multiple tiers comma-separated.');
    log('');
    return;
  }

  switch (subcommand) {
    case 'install': {
      const tierArg = parseTierFlag(args.tier);
      // --global targets the user-level config of the requested platform
      // (~/.claude/settings.json, ~/.grok/hooks/, …); claude is the default.
      const { targetRoot, platform } = resolveHookTarget(projectRoot, {
        global: args.global,
        platform: args.platform,
      });
      const result = await installHooks(targetRoot, {
        preset: args.preset,
        dry: args.dry,
        platform,
        tier: tierArg,
      });
      log('');
      if (result.platforms.length === 0) {
        for (const note of result.notes) logStep('·', note);
        log('');
        break;
      }
      const tierSuffix = result.tiers?.length ? ` + tier(s): ${result.tiers.join(', ')}` : '';
      if (result.written) {
        logStep('✓', `Installed preset "${result.preset}"${tierSuffix} across: ${result.platforms.join(', ')}`);
      } else if (args.dry) {
        logStep('◎', `Dry-run — no changes written (platforms: ${result.platforms.join(', ')}${tierSuffix})`);
      }
      for (const r of result.results) {
        log('');
        log(`  [${r.platform}]`);
        for (const file of r.files) {
          const rel = path.relative(projectRoot, file.path);
          logStep(file.deleted ? '−' : '→', rel);
        }
        for (const note of r.notes) logStep('·', note);
      }
      log('');
      break;
    }
    case 'uninstall': {
      const { targetRoot, platform } = resolveHookTarget(projectRoot, {
        global: args.global,
        platform: args.platform,
      });
      const result = await uninstallHooks(targetRoot, { dry: args.dry, platform });
      log('');
      if (result.platforms.length === 0) {
        for (const note of result.notes) logStep('·', note);
        log('');
        break;
      }
      if (result.written) {
        logStep('✓', `Uninstalled Rune entries across: ${result.platforms.join(', ')}`);
      } else if (args.dry) {
        logStep('◎', `Dry-run — would uninstall across: ${result.platforms.join(', ')}`);
      }
      for (const r of result.results) {
        log('');
        log(`  [${r.platform}]`);
        for (const file of r.files) {
          const rel = path.relative(projectRoot, file.path);
          logStep(file.deleted ? '−' : '→', rel);
        }
        for (const note of r.notes) logStep('·', note);
      }
      log('');
      break;
    }
    case 'status': {
      const tierArg = parseTierFlag(args.tier);
      const { targetRoot, platform } = resolveHookTarget(projectRoot, {
        global: args.global,
        platform: args.platform,
      });
      const result = await hookStatus(targetRoot, RUNE_ROOT, { platform, tier: tierArg });
      log('');
      if (result.platforms.length === 0) {
        for (const note of result.notes) logStep('·', note);
        log('');
        break;
      }
      for (const r of result.results) {
        log(`  [${r.platform}]${r.capability ? ` (${r.capability.maturity})` : ''}`);
        log(`    installed: ${r.installed ? 'yes' : 'no'}`);
        log(`    preset:    ${r.preset ?? 'none'}`);
        if (r.wired.length > 0) log(`    wired:     ${r.wired.join(', ')}`);
        if (r.missing.length > 0) logStep('⚠', `missing: ${r.missing.join(', ')}`);
        if (r.events) {
          for (const [event, skills] of Object.entries(r.events)) {
            log(`    ${event}: ${skills.join(', ')}`);
          }
        }
        for (const note of r.notes) logStep('·', note);
        log('');
      }
      if (result.tiers && result.tiers.length > 0) {
        log('  Tiers:');
        for (const t of result.tiers) {
          if (!t.found) {
            logStep('⚠', `${t.tier}: manifest not found${t.error ? ` (${t.error})` : ''}`);
          } else {
            const req = t.requiresOk ? 'env OK' : `missing env: ${t.requiresMissing.join(', ')}`;
            logStep('·', `${t.tier} v${t.version} — ${t.entries} entries — ${req}`);
          }
        }
        log('');
      }
      if (result.missingInRepo.length > 0) {
        logStep('⚠', `Skills referenced by presets but not found in repo: ${result.missingInRepo.join(', ')}`);
        log('');
      }
      break;
    }
    default:
      log(`  ✗ Unknown hooks subcommand: ${subcommand}. Run \`rune hooks\` for help.`);
      process.exit(1);
  }
}

// ─── Arg Parsing ───

// Flags that require a string value (not boolean)
const VALUE_REQUIRED_FLAGS = new Set([
  'platform',
  'output',
  'disable',
  'extensions',
  'days',
  'preset',
  'tier',
  'base',
  'oracle',
  'candidate',
  'corpus',
  'baseline',
  'findings',
  'manifest',
  'against',
  'reproduce',
  'key',
  'opencode-version',
]);

function parseTierFlag(raw) {
  if (!raw) return undefined;
  if (Array.isArray(raw)) {
    return raw
      .flatMap((v) => String(v).split(','))
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return String(raw)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function parseArgs(argv) {
  const args = {};
  const positional = [];

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const key = arg.slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith('--') && next !== '-h') {
        args[key] = next;
        i++;
      } else if (VALUE_REQUIRED_FLAGS.has(key)) {
        log(`  ✗ Flag --${key} requires a value. Example: --${key} <value>`);
        process.exit(1);
      } else {
        args[key] = true;
      }
    } else {
      positional.push(arg);
    }
  }

  return { command: positional[0], subcommand: positional[1], args, positional };
}

// ─── Main ───

async function main() {
  const rawArgv = process.argv.slice(2);

  // hook-dispatch bypasses parseArgs so flags like --gentle reach the dispatcher verbatim
  if (rawArgv[0] === 'hook-dispatch') {
    const exitCode = await dispatchHook(rawArgv.slice(1));
    process.exit(exitCode);
  }

  // console passes its argv through untouched to the Business console (its own flag parser)
  if (rawArgv[0] === 'console') {
    const { cmdConsole } = await import('../commands/console.js');
    const code = await cmdConsole({ projectRoot: process.cwd(), argv: rawArgv.slice(1), log });
    process.exit(code);
  }

  const { command, subcommand, args, positional } = parseArgs(rawArgv);
  const projectRoot = process.cwd();

  // Handle --version / -v as flag (not positional command)
  if (args.version || args.v) {
    const pkg = JSON.parse(await readFile(path.join(RUNE_ROOT, 'package.json'), 'utf-8'));
    log(`  rune v${pkg.version}`);
    return;
  }

  switch (command) {
    case 'init':
      await cmdInit(projectRoot, args);
      break;
    case 'build':
      await cmdBuild(projectRoot, args);
      break;
    case 'doctor':
      try {
        await cmdDoctor(projectRoot, args);
      } catch (err) {
        if (!args.json) throw err;
        log(
          `${JSON.stringify({ platform: null, healthy: false, checks: [], warnings: [], errors: [err.message] }, null, 2)}`,
        );
        process.exitCode = 1;
      }
      break;
    case 'route':
      cmdRoute(args);
      break;
    case 'config': {
      await cmdConfig(projectRoot, args, subcommand, positional);
      break;
    }
    case 'setup':
      await cmdSetup(projectRoot, args);
      break;
    case 'update':
      await cmdUpdate(projectRoot, args);
      break;
    case 'status':
      await cmdStatus(projectRoot, args);
      break;
    case 'visualize':
    case 'viz':
      await cmdVisualize(projectRoot, args);
      break;
    case 'analytics':
    case 'dash':
      await cmdAnalytics(projectRoot, args);
      break;
    case 'dashboard':
      await cmdDashboard(projectRoot, args);
      break;
    case 'hooks':
      await cmdHooks(projectRoot, args, subcommand);
      break;
    case 'serve': {
      // Lazy import — keeps the MCP SDK off the hot path for hook-dispatch & build.
      const { cmdServe } = await import('../serve/index.js');
      const pkg = JSON.parse(await readFile(path.join(RUNE_ROOT, 'package.json'), 'utf-8'));
      await cmdServe({ runeRoot: RUNE_ROOT, projectRoot, args, positional, version: pkg.version });
      break;
    }
    case 'verify': {
      const code = await runVerify(projectRoot, args);
      if (code) process.exit(code);
      break;
    }
    case 'whats-new':
    case 'changelog': {
      const code = printWhatsNew({ args, log });
      if (code) process.exit(code);
      break;
    }
    case 'version':
    case '--version':
    case '-v': {
      const pkg = JSON.parse(await readFile(path.join(RUNE_ROOT, 'package.json'), 'utf-8'));
      log(`  rune v${pkg.version}`);
      break;
    }
    case 'help':
    case '--help':
    case undefined:
      log('');
      log('  Rune CLI — Skill mesh for AI coding assistants');
      log('');
      log('  Commands:');
      log(
        '    setup    Interactive wizard — auto-detect tiers, pick scope, install hooks (recommended for first-time)',
      );
      log('             [--here|--global] [--tier pro,business] [--preset gentle|strict] [--dry]');
      log('    update   Update an existing install — git-pull detected tier repos, re-run the managed');
      log('             setup rewrite in place (reuses installed platforms/preset/tiers), verify with doctor');
      log('             [--no-pull] [--preset gentle|strict] [--tier pro,business] [--dry]');
      log('    init     Interactive setup for build pipeline (auto-detects platform)');
      log('    build    Compile skills for configured platform');
      log('             --manifest <path>        Write a build manifest (default: rune-manifest.json)');
      log('             --no-manifest            Skip the manifest');
      log('             --reproduce <manifest>   Rebuild in a temp dir and verify it matches');
      log('    doctor   Validate compiled output + mesh integrity');
      log('    route    Route a task to a model role by capability');
      log('             --requires a,b [--available a,b] [--prefer-local] [--json]');
      log('             --mesh   Mesh integrity only (reciprocals, versions, sections)');
      log('             --hooks  Hook drift report — compare installed vs canonical preset (reporter, exit 0)');
      log('             --against <manifest>  Hash the output and diff it against a build manifest');
      log('             --strict Fail on warnings (for CI)');
      log('    config   Inspect and fix project configuration (defaults → file → env → CLI)');
      log('             config explain [key]   Effective values and where each came from');
      log('             config get <key>       Print one value (scriptable)');
      log('             config path            Path of the config file in use');
      log('             config check           Unknown keys + version issues (exit 1 on problems)');
      log('             config migrate [--write]  Upgrade the file to the current format');
      log('    status   Project dashboard (skills, signals, packs, health)');
      log('    visualize  Interactive mesh graph (opens in browser)');
      log('    analytics  Usage analytics dashboard (Business tier)');
      log('    console    Business Console: deadlines, contracts, compliance, rules & sources (Business tier)');
      log('               [build|json] [--demo] [--project <dir>] [--port <n>] [--no-open] [--business-root <dir>]');
      log('    dashboard  Comprehension dashboard — Verdict hero + Govern + Measure + Understand tabs');
      log('               [--days <n>]  Lookback window for gate counts (default: 30)');
      log('    hooks      Install/uninstall/status for multi-platform auto-discipline');
      log(
        '               hooks install [--preset gentle|strict|off] [--platform claude|codex|cursor|windsurf|antigravity|grok|gemini|opencode|all] [--global]',
      );
      log('               hooks uninstall [--platform <name>|all]');
      log('               hooks status [--platform <name>|all]');
      log("    serve      Host this machine's skills (Free + Pro/Business) over MCP for any agent");
      log('               serve setup | status | connect <client> | key rotate  (docs/SERVE.md)');
      log('    verify    Mechanical verification — integrity, junk-match, oracle, reflect/lints');
      log('               --integrity        test-diff weakening (deleted/loosened asserts, skips, frozen paths)');
      log(
        '               --junk             tautological asserts, mock-echo, catch-all regex, empty snapshots, status-only',
      );
      log('               --lints            run .rune/lints/rules.json');
      log(
        '               --reflect          promote recurring review findings to rules + AGENTS.md/CLAUDE.md, then lint',
      );
      log('               --findings <file>  findings JSON/JSONL for --reflect (default .rune/review-findings.jsonl)');
      log('               --checks           run the project typecheck/lint/test (cached per tree; exit 2 when red)');
      log('               --oracle <cmd|url|dir>  compare a candidate against a reference on a corpus');
      log('               --candidate <cmd|url>   new implementation (required unless --oracle is a fixture dir)');
      log('               --corpus <dir>     oracle inputs (default .rune/oracle/corpus, or the fixture dir)');
      log('               --baseline <file>  accepted divergence fingerprints (default .rune/oracle/baseline.json)');
      log('               --staged           compare the index to HEAD (what a commit would land)');
      log('               --base <ref>       compare the worktree and index to <ref>');
      log('               --json             machine-readable fingerprints');
      log('               docs/VERIFY.md');
      log('    whats-new  Highlights of this release + link to the full changelog  [--json]');
      log('');
      log('  Options:');
      log(
        `    --platform <name>   Override platform (${listPlatforms()
          .filter((p) => p !== 'claude')
          .join(', ')})`,
      );
      log('    --output <dir>      Override output directory');
      log('    --disable <skills>  Comma-separated skills to disable');
      log('    --version, -v       Show version');
      log('');
      break;
    default:
      log(`  ✗ Unknown command: ${command}. Run \`rune help\` for usage.`);
      process.exit(1);
  }

  // Once per version, after a successful interactive command: what's new + changelog link.
  if (NOTICE_COMMANDS.has(command) && !process.exitCode) {
    const pkg = JSON.parse(await readFile(path.join(RUNE_ROOT, 'package.json'), 'utf-8'));
    await maybeShowWhatsNew({ command: command ?? 'help', args, version: pkg.version, log });
  }
}

/** Commands after which the once-per-version "what's new" notice may print (TTY only, never --json/CI). */
const NOTICE_COMMANDS = new Set(['setup', 'update', 'init', 'build', 'doctor', 'status', 'hooks', 'help', undefined]);

main().catch((err) => {
  console.error('  ✗ Fatal:', err.message);
  process.exit(1);
});
