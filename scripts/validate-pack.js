#!/usr/bin/env node

// validate-pack.js — Validates structural completeness of community PACK.md files
// Usage: node scripts/validate-pack.js [path-to-pack-dir]
// If no path given, validates all packs in .rune/community-packs/
// Exit 0 = all pass, Exit 1 = issues found

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));

// Required top-level sections in every PACK.md
const REQUIRED_SECTIONS = [
  '## Purpose',
  '## Triggers',
  '## Skills Included',
  '## Connections',
  '## Constraints',
  '## Sharp Edges',
  '## Done When',
  '## Cost Profile',
];

// Required YAML frontmatter fields
const REQUIRED_FRONTMATTER = ['name:', 'description:', 'layer:'];

export function isSplitPack(frontmatter) {
  return Boolean(frontmatter && /^\s*format:\s*["']?split["']?\s*$/m.test(frontmatter));
}

// Body of "## Skills Included" up to the next "## " heading (null if absent).
function skillsIncludedBody(content) {
  const m = /^## Skills Included[ \t]*$/m.exec(content);
  if (!m) return null;
  const rest = content.slice(m.index + m[0].length);
  const next = rest.search(/\n## /);
  return next < 0 ? rest : rest.slice(0, next);
}

// `skills/<file>.md` link targets inside the "## Skills Included" section, de-duplicated.
export function splitSkillLinks(content) {
  const body = skillsIncludedBody(content) ?? '';
  const links = [...body.matchAll(/\]\((?:\.\/)?(skills\/[^)\s#]+\.md)(?:#[^)]*)?\)/g)].map((m) => m[1]);
  return [...new Set(links)];
}

// `**Step 1**`, `**Step 1 — ...**`, `## Step 1 — ...`, `Step 2: ...` outside code fences.
export function hasWorkflowStep(text) {
  const prose = text.replace(/\r\n/g, '\n').replace(/^```[\s\S]*?^```/gm, '');
  return /^[ \t>]*(?:#{1,6}[ \t]*)?(?:\*\*)?Step[ \t]+\d+\b/im.test(prose);
}

export function parseFrontmatter(content) {
  const match = content.match(/^---\n([\s\S]*?)\n---/);
  if (!match) return null;
  return match[1];
}

export function validatePack(packDir) {
  const issues = [];
  const packName = basename(packDir);
  const packFile = join(packDir, 'PACK.md');

  if (!existsSync(packFile)) {
    issues.push(`${packName}: Missing PACK.md`);
    return issues;
  }

  const content = readFileSync(packFile, 'utf-8').replace(/\r\n/g, '\n');

  // Check frontmatter
  const frontmatter = parseFrontmatter(content);
  if (!frontmatter) {
    issues.push(`${packName}: Missing YAML frontmatter (---)`);
  } else {
    for (const field of REQUIRED_FRONTMATTER) {
      if (!frontmatter.includes(field)) {
        issues.push(`${packName}: Missing frontmatter field: ${field}`);
      }
    }
    // Must be L4
    if (frontmatter.includes('layer:') && !frontmatter.includes('L4')) {
      issues.push(`${packName}: Extension packs must be layer L4`);
    }
  }

  // Check required sections
  for (const section of REQUIRED_SECTIONS) {
    if (!content.includes(section)) {
      issues.push(`${packName}: Missing section: ${section}`);
    }
  }

  // Split packs (`format: split`, used by every pack under extensions/ since 039370c)
  // keep an index in PACK.md — a table under "## Skills Included" linking
  // `skills/<skill>.md` — and the skill bodies, with their workflow steps, in
  // those files. Monolithic packs keep `### skill` headers and steps inline.
  const split = isSplitPack(frontmatter);

  if (split) {
    const linked = splitSkillLinks(content);
    if (linked.length === 0) {
      issues.push(
        `${packName}: No skills found under "## Skills Included" (expected a table linking skills/<skill>.md)`,
      );
    }
    const missing = linked.filter((rel) => !existsSync(join(packDir, rel)));
    for (const rel of missing) {
      issues.push(`${packName}: skill file "${rel}" listed under "## Skills Included" but not found`);
    }
    // Pack-level, like the monolithic check: at least one skill has numbered steps.
    const hasSteps = linked
      .filter((rel) => !missing.includes(rel))
      .some((rel) => hasWorkflowStep(readFileSync(join(packDir, rel), 'utf-8')));
    if (linked.length > 0 && !hasSteps) {
      issues.push(`${packName}: Skills should have workflow steps (Step 1, Step 2, ...)`);
    }
  } else {
    // Check for at least one skill
    const skillHeaders = content.match(/### \w/g);
    if (!skillHeaders || skillHeaders.length === 0) {
      issues.push(`${packName}: No skills found under "## Skills Included" (expected ### headers)`);
    }

    // Check for workflow steps in skills
    if (!content.includes('**Step 1')) {
      issues.push(`${packName}: Skills should have workflow steps (Step 1, Step 2, ...)`);
    }
  }

  return issues;
}

// CLI entry point
const isMain =
  process.argv[1] && fileURLToPath(import.meta.url).endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop());
if (isMain) {
  const targetPath = process.argv[2];
  let packDirs = [];

  if (targetPath) {
    packDirs = [resolve(targetPath)];
  } else {
    // Validate all community packs
    const communityDir = join(process.cwd(), '.rune', 'community-packs');
    if (existsSync(communityDir)) {
      const entries = readdirSync(communityDir, { withFileTypes: true });
      packDirs = entries
        .filter((e) => e.isDirectory() && e.name !== 'node_modules')
        .map((e) => join(communityDir, e.name));
    }

    // Also validate core extension packs
    const extensionsDir = join(__dirname, '..', 'extensions');
    if (existsSync(extensionsDir)) {
      const entries = readdirSync(extensionsDir, { withFileTypes: true });
      packDirs = packDirs.concat(entries.filter((e) => e.isDirectory()).map((e) => join(extensionsDir, e.name)));
    }
  }

  if (packDirs.length === 0) {
    console.log('No extension packs found to validate.');
    process.exit(0);
  }

  let totalIssues = 0;
  let totalPacks = 0;

  for (const dir of packDirs) {
    totalPacks++;
    const issues = validatePack(dir);
    if (issues.length > 0) {
      totalIssues += issues.length;
      for (const issue of issues) {
        console.log(`  FAIL: ${issue}`);
      }
    } else {
      console.log(`  PASS: ${basename(dir)}`);
    }
  }

  console.log(`\n${totalPacks} packs validated, ${totalIssues} issues found.`);
  process.exit(totalIssues > 0 ? 1 : 0);
}
