import assert from 'node:assert';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { hasWorkflowStep, parseFrontmatter, splitSkillLinks, validatePack } from '../validate-pack.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

const VALID_PACK = `---
name: test-pack
description: A test pack
layer: L4
format: monolith
---

# test-pack

## Purpose
Test purpose

## Triggers
When testing

## Skills Included

### Skill One

**Step 1**: Do something

## Connections
- None

## Constraints
- None

## Sharp Edges

| Edge | Impact | Mitigation |
|------|--------|------------|
| None | - | - |

## Done When
- Tests pass

## Cost Profile
Low
`;

describe('validate-pack', () => {
  let tempDir;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'rune-pack-'));
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  describe('parseFrontmatter', () => {
    test('extracts frontmatter from content', () => {
      const fm = parseFrontmatter('---\nname: foo\nlayer: L4\n---\n# Content');
      assert.ok(fm.includes('name: foo'));
      assert.ok(fm.includes('layer: L4'));
    });

    test('returns null when no frontmatter', () => {
      assert.strictEqual(parseFrontmatter('# No frontmatter'), null);
    });
  });

  describe('validatePack', () => {
    test('passes for valid pack', () => {
      const packDir = join(tempDir, 'good-pack');
      mkdirSync(packDir);
      writeFileSync(join(packDir, 'PACK.md'), VALID_PACK);

      const issues = validatePack(packDir);
      assert.strictEqual(issues.length, 0);
    });

    test('fails when PACK.md is missing', () => {
      const packDir = join(tempDir, 'empty-pack');
      mkdirSync(packDir);

      const issues = validatePack(packDir);
      assert.strictEqual(issues.length, 1);
      assert.ok(issues[0].includes('Missing PACK.md'));
    });

    test('fails when frontmatter is missing', () => {
      const packDir = join(tempDir, 'no-fm');
      mkdirSync(packDir);
      writeFileSync(join(packDir, 'PACK.md'), '# No frontmatter\n\n## Purpose\nTest');

      const issues = validatePack(packDir);
      assert.ok(issues.some((i) => i.includes('Missing YAML frontmatter')));
    });

    test('fails when required frontmatter fields missing', () => {
      const packDir = join(tempDir, 'bad-fm');
      mkdirSync(packDir);
      writeFileSync(join(packDir, 'PACK.md'), '---\nname: test\n---\n# test\n## Purpose\nTest');

      const issues = validatePack(packDir);
      assert.ok(issues.some((i) => i.includes('Missing frontmatter field: description:')));
      assert.ok(issues.some((i) => i.includes('Missing frontmatter field: layer:')));
    });

    test('fails when layer is not L4', () => {
      const packDir = join(tempDir, 'bad-layer');
      mkdirSync(packDir);
      writeFileSync(join(packDir, 'PACK.md'), VALID_PACK.replace('layer: L4', 'layer: L2'));

      const issues = validatePack(packDir);
      assert.ok(issues.some((i) => i.includes('must be layer L4')));
    });

    test('fails when required sections missing', () => {
      const packDir = join(tempDir, 'missing-sections');
      mkdirSync(packDir);
      writeFileSync(join(packDir, 'PACK.md'), '---\nname: test\ndescription: test\nlayer: L4\n---\n# test');

      const issues = validatePack(packDir);
      assert.ok(issues.some((i) => i.includes('Missing section: ## Purpose')));
      assert.ok(issues.some((i) => i.includes('Missing section: ## Triggers')));
    });

    test('fails when no skill headers found', () => {
      const packDir = join(tempDir, 'no-skills');
      mkdirSync(packDir);
      const noSkills = VALID_PACK.replace('### Skill One\n\n**Step 1**: Do something', 'No skills here');
      writeFileSync(join(packDir, 'PACK.md'), noSkills);

      const issues = validatePack(packDir);
      assert.ok(issues.some((i) => i.includes('No skills found')));
    });

    test('fails when no workflow steps', () => {
      const packDir = join(tempDir, 'no-steps');
      mkdirSync(packDir);
      const noSteps = VALID_PACK.replace('**Step 1**: Do something', 'Just do it');
      writeFileSync(join(packDir, 'PACK.md'), noSteps);

      const issues = validatePack(packDir);
      assert.ok(issues.some((i) => i.includes('workflow steps')));
    });
  });

  describe('integration: real extensions', () => {
    test('validates actual extension packs', () => {
      const extDir = join(__dirname, '../../extensions');
      const packs = readdirSync(extDir, { withFileTypes: true })
        .filter((d) => d.isDirectory())
        .map((d) => d.name);

      assert.ok(packs.length >= 10, `Expected 10+ packs, got ${packs.length}`);

      const failures = [];
      for (const pack of packs) {
        failures.push(...validatePack(join(extDir, pack)));
      }
      assert.deepStrictEqual(failures, [], `extension packs fail validate-pack:\n${failures.join('\n')}`);
    });
  });

  describe('split packs', () => {
    const splitPack = (skills) => `---
name: split-pack
description: A split pack
metadata:
  layer: L4
  format: split
---

# split-pack

## Purpose
Test

## Triggers
Test

## Skills Included

| Skill | Model | Description |
|-------|-------|-------------|
${skills.map((s) => `| [${s}](skills/${s}.md) | sonnet | x |`).join('\n')}

## Connections
- None

## Constraints
- None

## Sharp Edges
- None

## Done When
- Tests pass

## Cost Profile
Low
`;

    function makePack(name, skills) {
      const packDir = join(tempDir, name);
      mkdirSync(join(packDir, 'skills'), { recursive: true });
      writeFileSync(join(packDir, 'PACK.md'), splitPack(Object.keys(skills)));
      for (const [skill, body] of Object.entries(skills)) {
        writeFileSync(join(packDir, 'skills', `${skill}.md`), body);
      }
      return packDir;
    }

    test('passes when the index links skill files and a skill has steps', () => {
      const dir = makePack('split-ok', {
        alpha: '# alpha\n\n## Step 1 — Do it\n',
        beta: '# beta\n\nNo numbered steps, shared patterns only.\n',
      });
      assert.deepStrictEqual(validatePack(dir), []);
    });

    test('fails when no linked skill file has workflow steps', () => {
      const dir = makePack('split-nosteps', { alpha: '# alpha\n\nOverview only.\n' });
      assert.ok(validatePack(dir).some((i) => i.includes('workflow steps')));
    });

    test('fails when a listed skill file is missing', () => {
      const dir = makePack('split-missing', { alpha: '# alpha\n\n**Step 1**: Do it\n' });
      rmSync(join(dir, 'skills', 'alpha.md'));
      assert.ok(validatePack(dir).some((i) => i.includes('listed under "## Skills Included" but not found')));
    });

    test('fails when the Skills Included table links no skill files', () => {
      const dir = makePack('split-empty', {});
      assert.ok(validatePack(dir).some((i) => i.includes('No skills found')));
    });

    test('splitSkillLinks only reads the Skills Included section', () => {
      const md = '## Skills Included\n\n| [a](skills/a.md) |\n\n## Connections\n\n[b](skills/b.md)\n';
      assert.deepStrictEqual(splitSkillLinks(md), ['skills/a.md']);
    });

    test('hasWorkflowStep accepts bold and heading step markers, ignores code fences', () => {
      assert.ok(hasWorkflowStep('**Step 1 — Name the goal**'));
      assert.ok(hasWorkflowStep('## Step 2 — Send'));
      assert.ok(!hasWorkflowStep('```\n**Step 1** inside a code sample\n```\n'));
      assert.ok(!hasWorkflowStep('Steps to follow'));
    });
  });
});
