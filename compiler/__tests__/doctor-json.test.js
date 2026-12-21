import assert from 'node:assert';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { doctorToJson, fixForCheck, formatDoctorJson, meshToJson } from '../doctor.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const RUNE_ROOT = path.resolve(HERE, '..', '..');
const RUNE_BIN = path.join(RUNE_ROOT, 'compiler', 'bin', 'rune.js');
// No rune.config.json here: doctor stays in source-only mode whatever the checkout has.
const EMPTY_CWD = mkdtempSync(path.join(tmpdir(), 'rune-doctor-json-'));
after(() => rmSync(EMPTY_CWD, { recursive: true, force: true }));

const results = {
  platform: 'opencode',
  checks: [
    { name: 'Config file', status: 'pass' },
    { name: 'Output directory', status: 'fail', detail: 'dist missing' },
    { name: 'Skill files', status: 'warn', detail: '3/4' },
  ],
  warnings: ['w1'],
  errors: ['e1'],
  healthy: false,
};

describe('fixForCheck', () => {
  test('maps known failing checks to one command', () => {
    assert.strictEqual(fixForCheck({ name: 'Config file', status: 'fail' }), 'rune init');
    assert.strictEqual(fixForCheck({ name: 'Output directory', status: 'fail' }), 'rune build');
    assert.strictEqual(fixForCheck({ name: 'Skill files', status: 'fail' }), 'rune build');
    assert.strictEqual(fixForCheck({ name: 'Cross-references', status: 'fail' }), 'rune build');
    assert.strictEqual(fixForCheck({ name: 'Tier coverage', status: 'fail' }), 'rune hooks status');
    assert.strictEqual(fixForCheck({ name: 'Config keys', status: 'warn' }), 'rune config migrate --write');
  });

  test('returns null for passing, unknown or source-side checks', () => {
    assert.strictEqual(fixForCheck({ name: 'Config file', status: 'pass' }), null);
    assert.strictEqual(fixForCheck({ name: 'Split packs', status: 'fail' }), null);
    assert.strictEqual(fixForCheck({ name: 'Mystery', status: 'fail' }), null);
    assert.strictEqual(fixForCheck(null), null);
  });
});

describe('doctorToJson', () => {
  test('keeps the check list and adds fix hints only where they exist', () => {
    const doc = doctorToJson(results);
    assert.strictEqual(doc.platform, 'opencode');
    assert.strictEqual(doc.healthy, false);
    assert.deepStrictEqual(doc.warnings, ['w1']);
    assert.deepStrictEqual(doc.errors, ['e1']);
    assert.strictEqual(doc.checks.find((c) => c.name === 'Output directory').fix, 'rune build');
    assert.strictEqual(doc.checks.find((c) => c.name === 'Config file').fix, undefined);
  });

  test('attaches mesh results when given', () => {
    const mesh = { checks: [], warnings: [], errors: [], stats: { skills: 67 } };
    const doc = doctorToJson(results, { mesh });
    assert.strictEqual(doc.mesh.stats.skills, 67);
    assert.strictEqual(doc.mesh.healthy, true);
  });

  test('formatDoctorJson is exactly one JSON document with no ANSI codes', () => {
    const text = formatDoctorJson(results);
    const hasEsc = (v) =>
      typeof v === 'string'
        ? v.includes('\u001b')
        : Array.isArray(v)
          ? v.some(hasEsc)
          : v && typeof v === 'object'
            ? Object.values(v).some(hasEsc)
            : false;
    assert.strictEqual(hasEsc(JSON.parse(text)), false);
    assert.deepStrictEqual(JSON.parse(text), doctorToJson(results));
  });

  test('meshToJson marks an unhealthy mesh and keeps the stats', () => {
    const doc = meshToJson({
      checks: [{ name: 'x', status: 'warn' }],
      warnings: ['w'],
      errors: [],
      stats: { skills: 3 },
    });
    assert.strictEqual(doc.healthy, false);
    assert.deepStrictEqual(doc.stats, { skills: 3 });
    assert.deepStrictEqual(doc.checks, [{ name: 'x', status: 'warn' }]);
  });
});

describe('doctor --json CLI', () => {
  test('stdout is one JSON document with the mesh embedded', () => {
    const out = execFileSync(process.execPath, [RUNE_BIN, 'doctor', '--json'], {
      encoding: 'utf8',
      cwd: EMPTY_CWD,
    });
    const doc = JSON.parse(out);
    assert.ok(Array.isArray(doc.checks));
    assert.ok(doc.mesh && typeof doc.mesh.stats.skills === 'number');
  });

  test('--mesh --json prints only the mesh document', () => {
    const out = execFileSync(process.execPath, [RUNE_BIN, 'doctor', '--mesh', '--json'], {
      encoding: 'utf8',
      cwd: EMPTY_CWD,
    });
    const doc = JSON.parse(out);
    assert.strictEqual(typeof doc.stats.skills, 'number');
    assert.ok(Array.isArray(doc.checks));
    assert.strictEqual(doc.platform, undefined);
  });

  test('--hooks --json wraps the drift report', () => {
    const out = execFileSync(process.execPath, [RUNE_BIN, 'doctor', '--hooks', '--json'], {
      encoding: 'utf8',
      cwd: EMPTY_CWD,
    });
    const doc = JSON.parse(out);
    assert.strictEqual(typeof doc.healthy, 'boolean');
    assert.ok(doc.hooks && Array.isArray(doc.hooks.findings));
  });
});
