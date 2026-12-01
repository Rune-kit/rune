/**
 * Emitter
 *
 * Writes transformed skill files to the platform's output directory.
 * Handles file naming, directory creation, index generation, and AGENTS.md creation.
 */

import { existsSync } from 'node:fs';
import { cp, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { extractCrossRefs, extractToolRefs, parseOrgConfig, parsePack, parseSkill, parseTemplate } from './parser.js';
import { transformBody, transformSkill } from './transformer.js';
import { rewriteReferencePaths } from './transforms/reference-paths.js';
import { resolveScriptsPath } from './transforms/scripts-path.js';

/**
 * Discover all SKILL.md files in the skills directory
 *
 * @param {string} skillsDir - path to skills/ directory
 * @returns {Promise<string[]>} array of SKILL.md file paths
 */
async function discoverSkills(skillsDir) {
  if (!existsSync(skillsDir)) return [];
  const entries = await readdir(skillsDir, { withFileTypes: true });
  const paths = [];

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const skillFile = path.join(skillsDir, entry.name, 'SKILL.md');
    if (existsSync(skillFile)) {
      paths.push(skillFile);
    }
  }

  return paths.sort();
}

/**
 * Discover standalone skills across Free and paid tiers.
 * Business > Pro > Free when the same skill directory name exists.
 *
 * Tier sources point at `<tier>/extensions`; standalone tier skills live in
 * the sibling `<tier>/skills` directory.
 *
 * @param {string} freeSkillsDir
 * @param {Object<string, string>} [tierSources]
 * @returns {Promise<Array<{path: string, tier: string, name: string}>>}
 */
export async function discoverTieredSkills(freeSkillsDir, tierSources = {}) {
  const skillMap = new Map();

  async function scanDir(skillsDir, tier) {
    for (const skillPath of await discoverSkills(skillsDir)) {
      const name = path.basename(path.dirname(skillPath));
      const priority = TIER_PRIORITY[tier] ?? 0;
      const existing = skillMap.get(name);
      if (!existing || priority > existing.priority) {
        skillMap.set(name, { path: skillPath, tier, name, priority });
      }
    }
  }

  await scanDir(freeSkillsDir, 'free');
  if (tierSources.pro) await scanDir(path.join(path.dirname(tierSources.pro), 'skills'), 'pro');
  if (tierSources.business) await scanDir(path.join(path.dirname(tierSources.business), 'skills'), 'business');

  return [...skillMap.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Discover all PACK.md files in the extensions directory
 *
 * @param {string} extensionsDir - path to extensions/ directory
 * @param {string[]} [enabledPacks] - list of enabled pack names (null = all)
 * @returns {Promise<string[]>} array of PACK.md file paths
 */
async function discoverPacks(extensionsDir, enabledPacks = null) {
  if (!existsSync(extensionsDir)) return [];

  const entries = await readdir(extensionsDir, { withFileTypes: true });
  const paths = [];

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    if (enabledPacks && !enabledPacks.includes(entry.name) && !enabledPacks.includes(`@rune/${entry.name}`)) {
      continue;
    }
    const packFile = path.join(extensionsDir, entry.name, 'PACK.md');
    if (existsSync(packFile)) {
      paths.push(packFile);
    }
  }

  return paths.sort();
}

/**
 * Copy extra directories from skill source to output
 * Copies directories except SKILL.md (already processed) and denylisted dirs
 *
 * @param {string} sourceSkillDir - e.g. skills/cook/
 * @param {string} outputSkillDir - e.g. .agents/skills/rune-cook/
 * @returns {Promise<string[]>} list of copied directory names
 */
const COPY_DENYLIST = new Set(['.git', 'node_modules', '__pycache__', '.DS_Store', '.venv', '.env']);

// Pack dirs whose content is already concatenated into the compiled pack body
const PACK_CONTENT_DIRS = new Set(['skills', 'templates']);

// Pack-level scripts/ ship next to the compiled pack (tests and caches stay behind)
const PACK_SCRIPTS_SKIP = new Set([...COPY_DENYLIST, 'tests', '__tests__']);

/**
 * Copy a pack's scripts/ folder into the compiled pack and return the
 * project-relative path that replaces {scripts_dir} in the pack's files.
 * Returns null when the pack has no scripts/ or the platform has no output dir.
 */
async function copyPackScripts(packDir, outPackRoot, adapter, packName) {
  const source = path.join(packDir, 'scripts');
  if (!adapter.outputDir || !existsSync(source)) return null;
  await cp(source, path.join(outPackRoot, 'scripts'), {
    recursive: true,
    filter: (src) => src === source || !PACK_SCRIPTS_SKIP.has(path.basename(src)),
  });
  return path.join(adapter.outputDir, `${adapter.skillPrefix || ''}ext-${packName}`, 'scripts').replaceAll('\\', '/');
}

async function copySkillExtraDirs(sourceSkillDir, outputSkillDir, skip = new Set()) {
  if (!existsSync(sourceSkillDir)) return [];

  const entries = await readdir(sourceSkillDir, { withFileTypes: true });
  // scripts/ is excluded: copyScriptsDir handles it explicitly (with stats counting)
  const dirs = entries.filter(
    (e) => e.isDirectory() && !COPY_DENYLIST.has(e.name) && e.name !== 'scripts' && !skip.has(e.name),
  );

  const copied = [];
  for (const dir of dirs) {
    const sourcePath = path.join(sourceSkillDir, dir.name);
    const outputPath = path.join(outputSkillDir, dir.name);
    await cp(sourcePath, outputPath, { recursive: true });
    copied.push(dir.name);
  }

  return copied;
}

/**
 * In a split pack's index, `references/x.md` usually names a file owned by
 * exactly one skill (`skills/<name>/references/x.md`). Point it there; leave
 * pack-level and ambiguous paths alone.
 */
function rewriteIndexRefs(text, splitFiles) {
  const REF = /(^|[\s([`'"])(references\/[\w./-]+\.(?:md|json|ya?ml|py|js|mjs|cjs|sh|txt|csv))/g;
  const SKILL_REF = /(^|[\s([`'"])([a-z0-9-]+)\/(references\/[\w./-]+\.(?:md|json|ya?ml|py|js|mjs|cjs|sh|txt|csv))/g;
  return text
    .replace(SKILL_REF, (match, lead, name, rel) => {
      const f = splitFiles.find((x) => x.name === name);
      return f && existsSync(path.join(f.sourceDir, 'skills', name, rel)) ? `${lead}skills/${name}/${rel}` : match;
    })
    .replace(REF, (match, lead, rel) => {
      const owners = splitFiles.filter((f) => existsSync(path.join(f.sourceDir, 'skills', f.name, rel)));
      if (owners.length !== 1) return match;
      return `${lead}skills/${owners[0].name}/${rel}`;
    });
}

/**
 * Write a split pack's per-skill files, their references/ folders and its
 * templates next to the compiled index SKILL.md (directory platforms only).
 *
 * Skill files are authored next to their references in two layouts:
 *   - `skills/<name>.md` + `skills/<name>/references/x.md`, linked as `references/x.md`
 *   - pack-level `references/<name>/x.md`, linked as `references/<name>/x.md`
 * In the output each skill file lives at `skills/<name>.md`, so links are
 * rewritten relative to that file: `<name>/references/x.md` or
 * `../references/<name>/x.md`. Links that resolve to no file stay as written.
 */
async function writeSplitPackFiles({
  splitFiles,
  packDir,
  outPackRoot,
  templates,
  adapter,
  coreSkillsDir,
  packScriptsPath,
}) {
  const outSkills = path.join(outPackRoot, 'skills');
  await mkdir(outSkills, { recursive: true });
  const REF = /(^|[\s([`'"])(references\/[\w./-]+\.(?:md|json|ya?ml|py|js|mjs|cjs|sh|txt|mmd|html|css|csv))/g;
  // `<core-skill>/references/x.md` → the compiled core skill two levels up
  // (also the monorepo form `../../../skills/<core-skill>/references/x.md`)
  const CORE_REF = /(^|[\s([`'"])(?:(?:\.\.\/)+skills\/)?([a-z0-9-]+)\/(references\/[\w./-]+\.(?:md|json|ya?ml|txt))/g;
  const prefix = adapter.skillPrefix || '';
  const rewriteCore = (text) =>
    coreSkillsDir
      ? text.replace(CORE_REF, (match, lead, name, rel) =>
          existsSync(path.join(coreSkillsDir, name, rel)) ? `${lead}../../${prefix}${name}/${rel}` : match,
        )
      : text;
  for (const f of splitFiles) {
    const ownDir = path.join(f.sourceDir, 'skills', f.name);
    let body = rewriteCore(resolveScriptsPath(transformBody(f.body, adapter), packScriptsPath));
    body = body.replace(REF, (match, lead, rel) => {
      if (existsSync(path.join(ownDir, rel))) return `${lead}${f.name}/${rel}`;
      if (existsSync(path.join(f.sourceDir, rel)) || existsSync(path.join(packDir, rel))) return `${lead}../${rel}`;
      return match;
    });
    await writeFile(path.join(outSkills, `${f.name}.md`), `${body}\n`, 'utf-8');
    if (existsSync(ownDir)) {
      await cp(ownDir, path.join(outSkills, f.name), {
        recursive: true,
        filter: (src) => !COPY_DENYLIST.has(path.basename(src)),
      });
    }
    // Inherited lower-tier skills may keep pack-level references in their own pack
    if (f.sourceDir !== packDir) {
      const inheritedRefs = path.join(f.sourceDir, 'references', f.name);
      if (existsSync(inheritedRefs)) {
        await cp(inheritedRefs, path.join(outPackRoot, 'references', f.name), { recursive: true });
      }
    }
  }
  if (templates.length > 0) {
    const outTemplates = path.join(outPackRoot, 'templates');
    await mkdir(outTemplates, { recursive: true });
    for (const t of templates) {
      const tBody = rewriteCore(resolveScriptsPath(transformBody(t.parsed.body, adapter), packScriptsPath)).replace(
        REF,
        (match, lead, rel) => (existsSync(path.join(packDir, rel)) ? `${lead}../${rel}` : match),
      );
      await writeFile(path.join(outTemplates, `${t.name}.md`), `${tBody}\n`, 'utf-8');
    }
  }
}

/**
 * Copy scripts directory from skill source to output.
 *
 * @param {string} sourceScriptsDir - e.g. skills/slides/scripts/
 * @param {string} outputScriptsDir - e.g. .cursor/skills/rune-slides/scripts/
 * @returns {Promise<string[]>} list of copied file paths
 */
async function copyScriptsDir(sourceScriptsDir, outputScriptsDir) {
  if (!existsSync(sourceScriptsDir)) return [];

  const entries = await readdir(sourceScriptsDir, { recursive: true, withFileTypes: true });
  const files = entries.filter((e) => e.isFile());
  if (entries.length === 0) return [];

  await cp(sourceScriptsDir, outputScriptsDir, { recursive: true });

  // Return relative paths within the scripts dir (same structure as source after recursive cp)
  return files.map((e) => {
    const parent = e.parentPath || e.path;
    return path.relative(sourceScriptsDir, path.join(parent, e.name));
  });
}

/**
 * Tier priority: higher number = higher priority (wins override)
 */
const TIER_PRIORITY = { free: 0, pro: 1, business: 2 };

/**
 * Normalize pack name for tier comparison.
 * Strips tier prefixes (pro-, business-) so packs can be compared across tiers.
 * e.g. "pro-product" → "product", "saas" → "saas"
 */
function normalizePackName(dirName) {
  return dirName.replace(/^(pro|business)-/, '');
}

/**
 * Discover packs across multiple tier sources and resolve overrides.
 * Business > Pro > Free: if the same normalized pack name exists in multiple tiers,
 * the highest-priority tier wins.
 *
 * @param {string} freeExtDir - path to free extensions/ directory
 * @param {Object<string, string>} [tierSources] - { pro: "/path/to/pro/extensions", business: "/path/to/business/extensions" }
 * @param {string[]} [enabledPacks] - list of enabled pack names (null = all)
 * @returns {Promise<Array<{path: string, tier: string, dirName: string}>>} resolved pack entries
 */
export async function discoverTieredPacks(freeExtDir, tierSources = {}, enabledPacks = null) {
  // Collect all packs with their tier info: Map<normalizedName, {path, tier, priority, dirName}>
  const packMap = new Map();

  // Helper: scan one extensions directory for packs
  async function scanDir(extDir, tier) {
    if (!existsSync(extDir)) return;
    const entries = await readdir(extDir, { withFileTypes: true });

    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (enabledPacks && !enabledPacks.includes(entry.name) && !enabledPacks.includes(`@rune/${entry.name}`)) {
        continue;
      }
      const packFile = path.join(extDir, entry.name, 'PACK.md');
      if (!existsSync(packFile)) continue;

      const normalized = normalizePackName(entry.name);
      const priority = TIER_PRIORITY[tier] ?? 0;
      const existing = packMap.get(normalized);

      // Higher priority tier wins — track overridden lower-tier entries for skill-level merging
      if (!existing || priority > existing.priority) {
        const overrides = existing
          ? [...(existing.overrides || []), { path: existing.path, tier: existing.tier, dirName: existing.dirName }]
          : [];
        packMap.set(normalized, { path: packFile, tier, priority, dirName: entry.name, overrides });
      }
    }
  }

  // Scan free first (lowest priority), then pro, then business
  await scanDir(freeExtDir, 'free');
  if (tierSources.pro) {
    await scanDir(tierSources.pro, 'pro');
  }
  if (tierSources.business) {
    await scanDir(tierSources.business, 'business');
  }

  // Return sorted by dirName for deterministic output
  return [...packMap.values()].sort((a, b) => a.dirName.localeCompare(b.dirName));
}

/**
 * Discover workflow templates in a pack's templates/ directory
 *
 * @param {string} packDir - path to the pack directory (e.g. extensions/pro-product/)
 * @returns {Promise<Array<{name: string, file: string, parsed: object}>>} array of parsed templates
 */
async function discoverTemplates(packDir) {
  const templatesDir = path.join(packDir, 'templates');
  if (!existsSync(templatesDir)) return [];

  const entries = await readdir(templatesDir, { withFileTypes: true });
  const templates = [];

  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.md')) continue;
    const filePath = path.join(templatesDir, entry.name);
    const content = await readFile(filePath, 'utf-8');
    const parsed = parseTemplate(content, filePath);
    templates.push({
      name: parsed.name || entry.name.replace(/\.md$/, ''),
      file: `templates/${entry.name}`,
      parsed,
    });
  }

  return templates.sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Load reference injection rules from all tier extension directories.
 * Each pack can have an inject.json file defining which references to inject
 * into Free core skills when that pack is installed.
 *
 * @param {string} freeExtDir - path to free extensions/ directory
 * @param {Object<string, string>} tierSources - { pro: "/path", business: "/path" }
 * @returns {Promise<Map<string, Array<{ref: string, context: string, packDir: string}>>>}
 *   Map of skillName → array of injections
 */
async function loadInjectionRules(freeExtDir, tierSources) {
  const injections = new Map(); // skillName → [{ref, context, packDir}]

  const extDirs = [freeExtDir, tierSources.pro, tierSources.business].filter(Boolean);

  for (const extDir of extDirs) {
    if (!existsSync(extDir)) continue;
    const entries = await readdir(extDir, { withFileTypes: true });

    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const injectFile = path.join(extDir, entry.name, 'inject.json');
      if (!existsSync(injectFile)) continue;

      try {
        const raw = await readFile(injectFile, 'utf-8');
        const config = JSON.parse(raw);
        const packDir = path.join(extDir, entry.name);

        for (const rule of config.injections || []) {
          if (!rule.skill || !rule.ref) continue;
          if (!injections.has(rule.skill)) {
            injections.set(rule.skill, []);
          }
          injections.get(rule.skill).push({
            ref: rule.ref,
            context: rule.context || '',
            packDir,
            pack: entry.name,
          });
        }
      } catch {
        // Invalid JSON — skip gracefully
      }
    }
  }

  return injections;
}

/**
 * Apply reference injections to a skill's body.
 * Reads the referenced files and appends them as context blocks.
 *
 * @param {string} body - original skill body
 * @param {Array<{ref: string, context: string, packDir: string}>} rules - injection rules
 * @returns {Promise<{body: string, count: number}>} injected body + count of injections applied
 */
async function applyInjections(body, rules) {
  const blocks = [];

  for (const rule of rules) {
    const refPath = path.join(rule.packDir, rule.ref);
    if (!existsSync(refPath)) continue;

    try {
      const content = await readFile(refPath, 'utf-8');
      // Strip frontmatter if present
      const cleaned = content
        .replace(/\r\n/g, '\n')
        .replace(/^---\n[\s\S]*?\n---\n?/, '')
        .trim();
      blocks.push(
        `\n\n<!-- Pro Reference: ${rule.pack}/${rule.ref} -->\n` +
          `<CONTEXT-INJECTION source="${rule.pack}" context="${rule.context}">\n` +
          `${cleaned}\n` +
          `</CONTEXT-INJECTION>`,
      );
    } catch {
      // Unreadable reference — skip
    }
  }

  return { body: body + blocks.join(''), count: blocks.length };
}

/**
 * Load org config from .rune/org/org.md if it exists.
 * Returns parsed org config or null if not present.
 */
async function loadOrgConfig(runeRoot, tierSources) {
  // Org templates are a Business feature — only load if business tier is available
  if (!tierSources || !tierSources.business) return null;

  const orgPath = path.join(runeRoot, '.rune', 'org', 'org.md');
  if (!existsSync(orgPath)) return null;

  try {
    const content = await readFile(orgPath, 'utf-8');
    return parseOrgConfig(content, orgPath);
  } catch {
    return null;
  }
}

/**
 * Generate <ORG-POLICY> block from org config for injection into sentinel/preflight.
 */
function buildOrgPolicyBlock(orgConfig, targetSkill) {
  if (!orgConfig) return null;

  const lines = [];
  lines.push(`\n\n<!-- Business: Organization Policy (${orgConfig.name}) -->`);
  lines.push(`<ORG-POLICY template="${orgConfig.name}" governance="${orgConfig.governanceLevel.level}">`);

  if (targetSkill === 'sentinel') {
    // Inject security + code review + deployment policies
    const security = orgConfig.policies.security || [];
    const codeReview = orgConfig.policies.code_review || [];
    const deployment = orgConfig.policies.deployment || [];

    if (security.length > 0) {
      lines.push('\n### Security Policies');
      for (const rule of security) {
        lines.push(`- **${rule.key}**: ${rule.value}`);
      }
    }
    if (codeReview.length > 0) {
      lines.push('\n### Code Review Policies');
      for (const rule of codeReview) {
        lines.push(`- **${rule.key}**: ${rule.value}`);
      }
    }
    if (deployment.length > 0) {
      lines.push('\n### Deployment Policies');
      for (const rule of deployment) {
        lines.push(`- **${rule.key}**: ${rule.value}`);
      }
    }
  } else if (targetSkill === 'preflight') {
    // Inject code review + deployment + approval flows
    const codeReview = orgConfig.policies.code_review || [];
    const deployment = orgConfig.policies.deployment || [];

    if (codeReview.length > 0) {
      lines.push('\n### Code Review Requirements');
      for (const rule of codeReview) {
        lines.push(`- **${rule.key}**: ${rule.value}`);
      }
    }
    if (deployment.length > 0) {
      lines.push('\n### Deployment Requirements');
      for (const rule of deployment) {
        lines.push(`- **${rule.key}**: ${rule.value}`);
      }
    }

    // Include approval flows
    const flows = orgConfig.approvalFlows;
    if (Object.keys(flows).length > 0) {
      lines.push('\n### Approval Flows');
      for (const [name, flow] of Object.entries(flows)) {
        lines.push(`\n**${name}**:`);
        lines.push('```');
        lines.push(flow);
        lines.push('```');
      }
    }
  }

  // Governance settings
  const gov = orgConfig.governanceLevel;
  if (gov.settings.length > 0) {
    lines.push('\n### Governance Settings');
    for (const setting of gov.settings) {
      lines.push(`- ${setting}`);
    }
  }

  lines.push('</ORG-POLICY>');
  return lines.join('\n');
}

/**
 * Generate output filename for a skill
 */
function outputFileName(skillName, adapter) {
  return `${adapter.skillPrefix}${skillName}${adapter.skillSuffix}${adapter.fileExtension}`;
}

/**
 * Build all skills for a target platform
 *
 * @param {object} options
 * @param {string} options.runeRoot - root of the Rune repo
 * @param {string} options.outputRoot - where to write output (project root or dist/)
 * @param {object} options.adapter - platform adapter
 * @param {string[]} [options.disabledSkills] - skills to skip
 * @param {string[]} [options.enabledPacks] - extension packs to include (null = all)
 * @param {Object<string, string>} [options.tierSources] - tier extension dirs { pro: "path", business: "path" }
 * @param {boolean} [options.emitIndex] - write skill-index.json (config `output.index`)
 * @returns {Promise<object>} build result stats
 */
export async function buildAll({
  runeRoot,
  outputRoot,
  adapter,
  disabledSkills = [],
  enabledPacks = null,
  tierSources = {},
  emitIndex = true,
  opencodeVersion = null,
}) {
  // Claude Code = passthrough, no build needed
  if (adapter.name === 'claude') {
    return {
      platform: 'claude',
      message: 'Claude Code uses source SKILL.md files directly. No compilation needed.',
      skillCount: 0,
      packCount: 0,
      files: [],
      externalFiles: [],
    };
  }

  const skillsDir = path.join(runeRoot, 'skills');
  const extensionsDir = path.join(runeRoot, 'extensions');
  const outputDir = path.join(outputRoot, adapter.outputDir);

  // Ensure output directory exists
  await mkdir(outputDir, { recursive: true });

  // Tier-aware pack discovery: if tierSources provided, resolve overrides
  const hasTiers = tierSources && (tierSources.pro || tierSources.business);
  const skillEntries = hasTiers
    ? await discoverTieredSkills(skillsDir, tierSources)
    : (await discoverSkills(skillsDir)).map((skillPath) => ({
        path: skillPath,
        tier: 'free',
        name: path.basename(path.dirname(skillPath)),
      }));
  const packEntries = hasTiers
    ? await discoverTieredPacks(extensionsDir, tierSources, enabledPacks)
    : (await discoverPacks(extensionsDir, enabledPacks)).map((p) => ({
        path: p,
        tier: 'free',
        dirName: path.basename(path.dirname(p)),
      }));

  const stats = {
    platform: adapter.name,
    skillCount: 0,
    coreSkillCount: 0,
    tierSkillCount: 0,
    packCount: 0,
    crossRefsResolved: 0,
    toolRefsResolved: 0,
    scriptsCopied: 0,
    templateCount: 0,
    injectionsApplied: 0,
    files: [],
    // Absolute paths written outside adapter.outputDir (AGENTS.md, index files,
    // openclaw manifest…). The build manifest hashes these too.
    externalFiles: [],
    skipped: [],
    errors: [],
    tierOverrides: [],
  };

  // Load reference injection rules from Pro/Business packs
  const injectionRules = hasTiers ? await loadInjectionRules(extensionsDir, tierSources) : new Map();

  // Load org config from .rune/org/org.md (Business feature)
  const orgConfig = await loadOrgConfig(runeRoot, tierSources);

  // Build skills — collect parsed data for skill-index + openclaw reuse
  const parsedSkills = [];

  // skill name → source dir, so reference paths can be rewritten per platform
  const skillDirs = new Map(
    skillEntries.map((e) => [e.name || path.basename(path.dirname(e.path)), path.dirname(e.path)]),
  );

  for (const skillEntry of skillEntries) {
    const skillPath = skillEntry.path;
    try {
      const content = await readFile(skillPath, 'utf-8');
      const parsed = parseSkill(content, skillPath);

      // Check disabled
      if (disabledSkills.includes(parsed.name)) {
        stats.skipped.push(parsed.name);
        continue;
      }

      const { header, body: rawBody, footer } = transformSkill(parsed, adapter);

      // Resolve {scripts_dir} placeholder if adapter supports scripts
      const skillSourceDir = path.dirname(skillPath);
      const scriptsSource = path.join(skillSourceDir, 'scripts');
      const hasScripts = existsSync(scriptsSource) && adapter.scriptsDir;
      const scriptsRelPath = hasScripts
        ? path.join(adapter.outputDir, adapter.scriptsDir(parsed.name)).replaceAll('\\', '/')
        : null;
      const scriptedBody = hasScripts ? resolveScriptsPath(rawBody, scriptsRelPath) : rawBody;
      const body = rewriteReferencePaths(scriptedBody, { skillName: parsed.name, skillDirs, adapter });

      // Warn if {scripts_dir} placeholder exists but no scripts/ folder to resolve it
      if (!hasScripts && rawBody.includes('{scripts_dir}')) {
        stats.errors.push({
          file: skillPath,
          error: `{scripts_dir} placeholder found but no scripts/ directory exists for skill "${parsed.name}"`,
        });
      }

      // Apply reference injections from Pro/Business packs
      let finalBody = body;
      if (injectionRules.has(parsed.name)) {
        const { body: injectedBody, count } = await applyInjections(body, injectionRules.get(parsed.name));
        finalBody = injectedBody;
        stats.injectionsApplied += count;
      }

      // Inject org policies into sentinel/preflight (Business feature)
      if (orgConfig && (parsed.name === 'sentinel' || parsed.name === 'preflight')) {
        const orgBlock = buildOrgPolicyBlock(orgConfig, parsed.name);
        if (orgBlock) {
          finalBody += orgBlock;
          stats.orgPoliciesInjected = (stats.orgPoliciesInjected || 0) + 1;
        }
      }

      const output = [header, finalBody, footer].filter(Boolean).join('\n');

      let outputPath;
      let displayName;
      let skillDir = null;

      if (adapter.useSkillDirectories) {
        // Directory-per-skill: .agents/skills/rune-{name}/SKILL.md
        const dirName = `${adapter.skillPrefix}${parsed.name}`;
        skillDir = path.join(outputDir, dirName);
        await mkdir(skillDir, { recursive: true });
        outputPath = path.join(skillDir, adapter.skillFileName || 'SKILL.md');
        displayName = `${dirName}/${adapter.skillFileName || 'SKILL.md'}`;
      } else {
        const fileName = outputFileName(parsed.name, adapter);
        outputPath = path.join(outputDir, fileName);
        displayName = fileName;
      }

      await writeFile(outputPath, output, 'utf-8');

      // Copy extra directories (references/, etc.) from skill source.
      // Single-file platforms get them in a sibling folder (`rune-cook/references/`)
      // so progressive-disclosure content is never dropped.
      if (adapter.useSkillDirectories && skillDir) {
        await copySkillExtraDirs(skillSourceDir, skillDir);
      } else {
        await copySkillExtraDirs(skillSourceDir, path.join(outputDir, `${adapter.skillPrefix}${parsed.name}`));
      }

      // Copy scripts/ directory if present
      if (hasScripts) {
        const scriptsOutput = path.join(outputDir, adapter.scriptsDir(parsed.name));
        const copied = await copyScriptsDir(scriptsSource, scriptsOutput);
        stats.scriptsCopied += copied.length;
      }

      parsedSkills.push(parsed);
      stats.skillCount++;
      if (skillEntry.tier === 'free') stats.coreSkillCount++;
      else stats.tierSkillCount++;
      stats.crossRefsResolved += parsed.crossRefs.length;
      stats.toolRefsResolved += parsed.toolRefs.length;
      stats.files.push(displayName);
    } catch (err) {
      stats.errors.push({ file: skillPath, error: err.message });
    }
  }

  // Build extension packs (tier-aware)
  for (const packEntry of packEntries) {
    try {
      const packPath = packEntry.path;
      const content = await readFile(packPath, 'utf-8');
      const parsed = parsePack(content, packPath);
      const packName = packEntry.dirName;
      const packDir = path.dirname(packPath);

      // Track tier overrides for reporting
      if (packEntry.tier !== 'free') {
        stats.tierOverrides.push({ pack: packName, tier: packEntry.tier });
      }

      // Tier Override: merge skill manifests from lower tiers
      // If a Pro/Business pack overrides a Free pack, inherit skills the higher tier doesn't provide
      if (packEntry.overrides?.length > 0 && parsed.isSplit && parsed.skillManifest.length > 0) {
        const winnerSkillNames = new Set(parsed.skillManifest.map((s) => s.name));
        for (const lower of packEntry.overrides) {
          try {
            const lowerContent = await readFile(lower.path, 'utf-8');
            const lowerParsed = parsePack(lowerContent, lower.path);
            if (lowerParsed.isSplit) {
              const lowerPackDir = path.dirname(lower.path);
              for (const lowerSkill of lowerParsed.skillManifest) {
                if (!winnerSkillNames.has(lowerSkill.name)) {
                  // Inherit skill from lower tier — track source directory for file resolution
                  parsed.skillManifest.push({ ...lowerSkill, _sourceDir: lowerPackDir });
                  winnerSkillNames.add(lowerSkill.name);
                  stats.tierOverrides.push({ pack: packName, skill: lowerSkill.name, inherited: lower.tier });
                }
              }
            }
          } catch {
            // Lower-tier pack unreadable — skip gracefully
          }
        }
      }

      // For split packs: auto-discover skill files from skills/ subdir when manifest is empty
      if (parsed.isSplit && parsed.skillManifest.length === 0) {
        const skillsSubdir = path.join(packDir, 'skills');
        if (existsSync(skillsSubdir)) {
          const skillFiles = (await readdir(skillsSubdir))
            // `<skill>-evals.md` / `evals.md` are test fixtures, not skills
            .filter((f) => f.endsWith('.md') && !f.endsWith('-evals.md') && f !== 'evals.md')
            .sort();
          for (const sf of skillFiles) {
            parsed.skillManifest.push({ name: sf.replace(/\.md$/, ''), file: `skills/${sf}` });
          }
        }
      }

      // Split packs. Directory platforms (Grok Build, Cursor, Codex, Antigravity …)
      // get a short index SKILL.md plus one file per skill under skills/ and the
      // skills' own references/ — progressive disclosure, so a 20-skill pack
      // doesn't land as one 600 KB SKILL.md (Grok inlines at most 100 KB) and
      // every `references/…` link still resolves. Single-file platforms keep
      // the concatenated body (they have no folder to put the files in).
      const splitFiles = adapter.useSkillDirectories && parsed.isSplit ? [] : null;
      if (parsed.isSplit && parsed.skillManifest.length > 0) {
        const skillBodies = [];
        for (const skill of parsed.skillManifest) {
          // Resolve skill file path — use _sourceDir for inherited lower-tier skills
          const sourceDir = skill._sourceDir || packDir;
          const skillPath = path.join(sourceDir, skill.file);
          if (existsSync(skillPath)) {
            const skillContent = await readFile(skillPath, 'utf-8');
            // Strip frontmatter from skill file — we only need the body
            const normalized = skillContent.replace(/\r\n/g, '\n');
            const skillBodyMatch = normalized.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
            const skillBody = skillBodyMatch ? skillBodyMatch[2].trim() : skillContent.trim();
            if (splitFiles) {
              const desc = skillBodyMatch?.[1].match(/^description:\s*"?(.*?)"?\s*$/m)?.[1] || '';
              splitFiles.push({ name: skill.name, file: skill.file, sourceDir, body: skillBody, description: desc });
            } else {
              skillBodies.push(skillBody);
            }
          } else {
            stats.errors.push({ file: skillPath, error: `Skill file not found (listed in ${packPath} manifest)` });
          }
        }
        if (splitFiles) {
          const rows = splitFiles.map((f) => {
            const short = f.description.length > 160 ? `${f.description.slice(0, 157).trimEnd()}…` : f.description;
            return `| \`${f.name}\` | [\`skills/${f.name}.md\`](skills/${f.name}.md) | ${short.replace(/\|/g, '\\|')} |`;
          });
          parsed.body = [
            parsed.body,
            '',
            '## Skill files',
            '',
            'This pack is split for progressive disclosure: read only the skill file you need, then the references it points to. Paths are relative to this folder.',
            '',
            '| Skill | File | What it does |',
            '|---|---|---|',
            ...rows,
          ].join('\n');
        } else {
          // Concatenate: index body + all skill bodies
          parsed.body = `${parsed.body}\n\n${skillBodies.join('\n\n---\n\n')}`;
        }
        // Re-extract refs from the full body (index + skills) so mesh stats stay complete
        const allBodies = splitFiles ? [parsed.body, ...splitFiles.map((f) => f.body)].join('\n') : parsed.body;
        parsed.crossRefs = extractCrossRefs(allBodies);
        parsed.toolRefs = extractToolRefs(allBodies);
      }

      // Discover and append workflow templates (Pro/Business packs)
      const templates = await discoverTemplates(packDir);
      if (templates.length > 0) {
        const tableRows = templates.map(
          (t) =>
            `| \`${t.name}\` | ${t.parsed.description.slice(0, 100)} | chain: ${t.parsed.chain} |${splitFiles ? ` [\`templates/${t.name}.md\`](templates/${t.name}.md) |` : ''}`,
        );
        const templateSection = [
          '',
          '## Workflow Templates',
          '',
          'Pre-built multi-phase workflows for `cook --template <name>`:',
          '',
          ...(splitFiles ? ['| Template | Purpose | Chain | File |', '|---|---|---|---|'] : []),
          ...tableRows,
          '',
          ...(splitFiles
            ? []
            : templates.map((t) => {
                const header = `### Template: ${t.name}`;
                return `${header}\n\n${t.parsed.body}`;
              })),
        ];
        parsed.body = `${parsed.body}\n\n${templateSection.join('\n')}`;
        // Re-extract refs after template injection
        if (!splitFiles) {
          parsed.crossRefs = extractCrossRefs(parsed.body);
          parsed.toolRefs = extractToolRefs(parsed.body);
        }
        stats.templateCount = (stats.templateCount || 0) + templates.length;
      }

      // Normalize pack name for headers (ext-trading instead of @rune/trading)
      parsed.name = `ext-${packName}`;

      const { header, body: packBody, footer } = transformSkill(parsed, adapter);
      const outPackRoot = path.join(outputDir, `${adapter.skillPrefix}ext-${packName}`);
      // Pack-level scripts/ ship next to the compiled pack; {scripts_dir} points at them.
      const packScriptsPath = await copyPackScripts(packDir, outPackRoot, adapter, packName);
      // Pack-level reference folders (e.g. zalo/references/) ship next to the
      // compiled pack, and their paths are rewritten for single-file platforms.
      const packRefDirs = new Map([[parsed.name, packDir]]);
      const body = rewriteReferencePaths(resolveScriptsPath(packBody, packScriptsPath), {
        skillName: parsed.name,
        skillDirs: packRefDirs,
        adapter,
      });
      const output = [header, body, footer].filter(Boolean).join('\n');
      await copySkillExtraDirs(packDir, outPackRoot, PACK_CONTENT_DIRS);
      if (splitFiles) {
        await writeSplitPackFiles({
          splitFiles,
          packDir,
          outPackRoot,
          templates,
          adapter,
          coreSkillsDir: skillsDir,
          packScriptsPath,
        });
      }

      let outputPath;
      let displayName;

      if (adapter.useSkillDirectories) {
        const dirName = `${adapter.skillPrefix}ext-${packName}`;
        const outPackDir = path.join(outputDir, dirName);
        await mkdir(outPackDir, { recursive: true });
        outputPath = path.join(outPackDir, adapter.skillFileName || 'SKILL.md');
        displayName = `${dirName}/${adapter.skillFileName || 'SKILL.md'}`;
      } else {
        const fileName = outputFileName(`ext-${packName}`, adapter);
        outputPath = path.join(outputDir, fileName);
        displayName = fileName;
      }

      await writeFile(outputPath, splitFiles ? rewriteIndexRefs(output, splitFiles) : output, 'utf-8');

      stats.packCount++;
      stats.files.push(displayName);
    } catch (err) {
      stats.errors.push({ file: packPath, error: err.message });
    }
  }

  // Generate index file
  const indexContent = generateIndex(stats, adapter);
  const indexFileName = outputFileName('index', adapter);
  await writeFile(path.join(outputDir, indexFileName), indexContent, 'utf-8');
  stats.files.push(indexFileName);

  // Generate skill-index.json — compiled intent mesh for auto-trigger hooks.
  // `output.index: false` opts out (the file is large and some platforms never read it).
  if (emitIndex) {
    const skillIndex = generateSkillIndex(parsedSkills);
    await writeFile(path.join(outputDir, 'skill-index.json'), `${JSON.stringify(skillIndex, null, 2)}\n`, 'utf-8');
    stats.files.push('skill-index.json');
  }

  // Generic extra-files hook: any adapter can emit additional index/bundle files
  // alongside per-skill files (e.g. aider's .aider.conf.yml, qwen's QWEN.md, gemini's GEMINI.md bundle).
  // Hook contract: paths MUST be relative to outputRoot — absolute paths are rejected to prevent
  // accidental writes outside the project tree. Adapters receive a frozen stats snapshot so reads
  // are deterministic regardless of where the hook fires relative to other emit steps.
  if (typeof adapter.generateExtraFiles === 'function') {
    const frozenStats = Object.freeze({ ...stats, files: Object.freeze([...stats.files]) });
    const extras = await adapter.generateExtraFiles({
      parsedSkills,
      stats: frozenStats,
      runeRoot,
      outputRoot,
      outputDir,
      opencodeVersion,
    });
    if (Array.isArray(extras)) {
      const outputRootResolved = path.resolve(outputRoot);
      for (const extra of extras) {
        if (!extra || !extra.path || extra.content == null) continue;
        if (path.isAbsolute(extra.path)) {
          stats.errors.push({
            adapter: adapter.name,
            error: `generateExtraFiles must return relative paths, got absolute: ${extra.path}`,
          });
          continue;
        }
        const fullPath = path.resolve(outputRootResolved, extra.path);
        if (fullPath !== outputRootResolved && !fullPath.startsWith(outputRootResolved + path.sep)) {
          stats.errors.push({
            adapter: adapter.name,
            error: `generateExtraFiles path escapes outputRoot: ${extra.path}`,
          });
          continue;
        }
        await mkdir(path.dirname(fullPath), { recursive: true });
        await writeFile(fullPath, extra.content, 'utf-8');
        stats.files.push(path.relative(outputRoot, fullPath).replaceAll('\\', '/'));
        stats.externalFiles.push(fullPath);
      }
    }
  }

  // OpenClaw adapter: generate manifest + TypeScript entry point
  if (adapter.name === 'openclaw' && adapter.generateManifest && adapter.generateEntryPoint) {
    const pluginJsonPath = path.join(runeRoot, '.claude-plugin', 'plugin.json');
    let pluginJson = { version: '0.0.0' };
    if (existsSync(pluginJsonPath)) {
      pluginJson = JSON.parse(await readFile(pluginJsonPath, 'utf-8'));
    }

    // Read skill-router content for system prompt injection
    const routerPath = path.join(runeRoot, 'skills', 'skill-router', 'SKILL.md');
    let routerContent = '';
    if (existsSync(routerPath)) {
      routerContent = await readFile(routerPath, 'utf-8');
    }

    // Write openclaw.plugin.json to parent of skills dir (.openclaw/rune/)
    const openclawRoot = path.resolve(outputDir, '..');
    const manifest = adapter.generateManifest(parsedSkills, pluginJson);
    const manifestPath = path.join(openclawRoot, 'openclaw.plugin.json');
    await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf-8');
    stats.files.push('openclaw.plugin.json');
    stats.externalFiles.push(manifestPath);

    // Write src/index.ts entry point
    const srcDir = path.join(openclawRoot, 'src');
    await mkdir(srcDir, { recursive: true });
    const entryPoint = adapter.generateEntryPoint(parsedSkills, routerContent);
    const entryPointPath = path.join(srcDir, 'index.ts');
    await writeFile(entryPointPath, entryPoint, 'utf-8');
    stats.files.push('src/index.ts');
    stats.externalFiles.push(entryPointPath);

    // Write README.md + SKILL.md for ClawHub listing page
    if (adapter.generateReadme) {
      const readme = adapter.generateReadme(parsedSkills, pluginJson);
      const readmePath = path.join(openclawRoot, 'README.md');
      await writeFile(readmePath, readme, 'utf-8');
      stats.files.push('README.md');
      stats.externalFiles.push(readmePath);
      // SKILL.md required by clawhub publish
      const skillListingPath = path.join(openclawRoot, 'SKILL.md');
      await writeFile(skillListingPath, readme, 'utf-8');
      stats.files.push('SKILL.md');
      stats.externalFiles.push(skillListingPath);
    }
  }

  return stats;
}

/**
 * Generate an index file listing all compiled skills
 */
function generateIndex(stats, adapter) {
  const lines = [
    '# Rune Skill Index',
    '',
    `> Platform: ${adapter.name} | Skills: ${stats.skillCount} | Extensions: ${stats.packCount}${stats.templateCount > 0 ? ` | Templates: ${stats.templateCount}` : ''}${stats.injectionsApplied > 0 ? ` | Injections: ${stats.injectionsApplied}` : ''}`,
    '',
    '## Core Skills',
    '',
    ...stats.files.filter((f) => !f.match(/[-/]ext-/) && !f.includes('index')).map((f) => `- ${f}`),
    '',
  ];

  const extFiles = stats.files.filter((f) => f.match(/[-/]ext-/));
  if (extFiles.length > 0) {
    lines.push('## Extension Packs', '', ...extFiles.map((f) => `- ${f}`), '');
  }

  lines.push('---', '> Rune Skill Mesh — https://github.com/rune-kit/rune');

  return lines.join('\n');
}

/**
 * Intent keyword patterns for each skill — extracted from description + Triggers section
 * Maps common user intent words to the skill that handles them
 */
const INTENT_KEYWORDS = {
  cook: ['implement', 'build', 'create', 'add', 'feature', 'fix', 'code', 'write', 'make', 'develop'],
  team: ['parallel', 'split', 'multiple', 'large', 'many files', 'multi-module'],
  launch: ['deploy', 'launch', 'release', 'ship', 'publish', 'production'],
  rescue: ['legacy', 'refactor', 'modernize', 'rescue', 'clean up', 'old code', 'messy'],
  scaffold: ['new project', 'bootstrap', 'scaffold', 'init', 'greenfield', 'starter'],
  plan: ['plan', 'architect', 'design system', 'roadmap', 'strategy'],
  brainstorm: ['brainstorm', 'explore', 'ideas', 'alternatives', 'approaches'],
  debug: ['debug', 'error', 'bug', 'broken', 'trace', 'diagnose', 'crash', 'fail'],
  fix: ['fix', 'patch', 'hotfix', 'resolve', 'repair'],
  test: ['test', 'tdd', 'coverage', 'unit test', 'e2e', 'spec'],
  review: ['review', 'code review', 'check quality', 'audit code'],
  sentinel: ['security', 'vulnerability', 'owasp', 'secret', 'audit security'],
  preflight: ['pre-commit', 'quality gate', 'check before'],
  deploy: ['deploy', 'ci/cd', 'pipeline', 'kubernetes', 'docker'],
  design: ['ui', 'ux', 'design', 'layout', 'component design', 'wireframe'],
  perf: ['performance', 'slow', 'optimize', 'n+1', 'memory leak', 'bundle size'],
  db: ['database', 'migration', 'schema', 'sql', 'query', 'index'],
  audit: ['audit', 'health check', 'project assessment', 'codebase review'],
  onboard: ['onboard', 'setup', 'configure project', 'get started'],
  docs: ['document', 'readme', 'api docs', 'changelog'],
  ba: ['requirements', 'business analysis', 'user stories', 'stakeholder'],
  adversary: ['red team', 'challenge', 'stress test', 'edge case'],
  incident: ['incident', 'outage', 'downtime', 'postmortem'],
  surgeon: ['refactor', 'extract', 'strangler', 'decompose'],
  'mcp-builder': ['mcp', 'mcp server', 'tool server', 'model context'],
  'skill-forge': ['new skill', 'create skill', 'edit skill'],
  'review-intake': ['pr feedback', 'review comments', 'received review'],
  'logic-guardian': ['business logic', 'protect logic', 'critical path'],
  marketing: ['marketing', 'landing page', 'seo', 'social media', 'copy'],
  retro: ['retrospective', 'sprint review', 'velocity', 'team health'],
};

/**
 * Generate skill-index.json — compiled intent mesh for runtime auto-trigger
 *
 * Extracts from parsed skills: name, description, layer, model, group,
 * cross-references (connections), and maps intent keywords to skill chains.
 *
 * @param {Array} parsedSkills - array of parsed skill objects
 * @returns {object} skill index with graph + intents
 */
export function generateSkillIndex(parsedSkills) {
  // Build adjacency graph from cross-references
  const graph = {};
  const skills = {};

  for (const skill of parsedSkills) {
    const outbound = [...new Set(skill.crossRefs.map((r) => r.skillName))];
    graph[skill.name] = outbound;
    skills[skill.name] = {
      layer: skill.layer,
      model: skill.model,
      group: skill.group,
      description: skill.description.slice(0, 200),
      connections: outbound,
      ...(skill.signals ? { signals: skill.signals } : {}),
    };
  }

  // Build signal graph — maps each signal to its emitters and listeners
  const signalGraph = buildSignalGraph(parsedSkills);

  // Build intent patterns from INTENT_KEYWORDS + skill descriptions
  const intents = {};
  for (const [skillName, keywords] of Object.entries(INTENT_KEYWORDS)) {
    if (!skills[skillName]) continue;
    const skill = skills[skillName];

    // Build chain: primary skill + its direct connections (1-hop)
    const chain = [skillName, ...graph[skillName].filter((c) => skills[c]).slice(0, 5)];

    intents[skillName] = {
      keywords,
      layer: skill.layer,
      model: skill.model,
      chain,
    };
  }

  return {
    version: 2,
    // No `generated` timestamp: this file is a compiled artifact and every build
    // must be byte-identical, otherwise manifests and committed indexes churn on
    // every run. Provenance lives in rune-manifest.json instead.
    skillCount: parsedSkills.length,
    skills,
    graph,
    signals: signalGraph,
    intents,
  };
}

/**
 * Build signal graph from parsed skills' emit/listen declarations.
 * Maps each signal name to its emitters and listeners.
 *
 * @param {Array} parsedSkills
 * @returns {object} { "code.changed": { emitters: ["fix"], listeners: ["test", "review"] } }
 */
function buildSignalGraph(parsedSkills) {
  const signals = {};

  for (const skill of parsedSkills) {
    if (!skill.signals) continue;

    for (const signal of skill.signals.emit) {
      if (!signals[signal]) signals[signal] = { emitters: [], listeners: [] };
      signals[signal].emitters.push(skill.name);
    }

    for (const signal of skill.signals.listen) {
      if (!signals[signal]) signals[signal] = { emitters: [], listeners: [] };
      signals[signal].listeners.push(skill.name);
    }
  }

  // Sort for deterministic output
  for (const entry of Object.values(signals)) {
    entry.emitters.sort();
    entry.listeners.sort();
  }

  return signals;
}
