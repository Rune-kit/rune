import assert from 'node:assert';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';
import {
  buildCriticalJson,
  detectCriticalZones,
  detectInvariants,
  renderInvariants,
} from '../../skills/onboard/scripts/detect-invariants.js';
import { runOnboardInvariants } from '../../skills/onboard/scripts/onboard-invariants.js';
import { completionGate } from '../commands/hook-dispatch.js';
import { criticalReminder, loadCritical, pathsFromPorcelain, touchedZones } from '../lib/critical-zones.js';

function scaffold(files) {
  const root = mkdtempSync(path.join(tmpdir(), 'rune-critical-'));
  for (const [rel, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    writeFileSync(path.join(root, rel), content);
  }
  return root;
}

const PROJECT = {
  'package.json': '{"name":"x"}',
  'src/payments/charge.js': 'export const charge = (amountCents) => amountCents;\n',
  'src/auth/login.js': 'export const login = () => true;\n',
  'src/util/hash.js': "import bcrypt from 'bcrypt';\nexport const h = (p) => bcrypt.hash(p, 10);\n",
  'src/lib/queue-runner.js': "import { Worker } from 'node:worker_threads';\nexport const w = Worker;\n",
  'db/migrations/001_init.js': "export const up = (knex) => knex.schema.createTable('users', () => {});\n",
  'src/format/csv.js': 'export function parseCsv(text) { return text.split("\\n"); }\n',
  'src/ui/button.js': 'export const Button = () => null;\n',
  'tests/payments/charge.test.js': 'test("x", () => {});\n',
};

describe('critical zones — detection (P0-3)', () => {
  test('tags money, auth, crypto-ish, concurrency, migration and parser code; skips plain UI and tests', async () => {
    const root = scaffold(PROJECT);
    try {
      const result = await detectInvariants({ root });
      const tags = Object.fromEntries(result.zones.map((z) => [z.tag, z]));
      assert.ok(tags.money?.files.includes('src/payments/charge.js'), JSON.stringify(result.zones));
      assert.ok(tags.auth?.files.includes('src/auth/login.js'));
      assert.ok(tags.auth?.files.includes('src/util/hash.js'), 'bcrypt content signal → auth');
      assert.ok(tags.concurrency?.files.includes('src/lib/queue-runner.js'));
      assert.ok(tags.migration?.globs.includes('db/migrations/**'));
      assert.ok(tags.parser?.files.includes('src/format/csv.js'));
      const all = result.zones.flatMap((z) => z.files);
      assert.ok(!all.includes('src/ui/button.js'));
      assert.ok(!all.some((f) => f.startsWith('tests/')));
      for (const z of result.zones) assert.ok(z.why.length > 10);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('state rules feed the state-machine tag', async () => {
    const zones = await detectCriticalZones('/x', { files: [] }, [{ where: ['src/order.ts'] }]);
    assert.deepStrictEqual(
      zones.map((z) => z.tag),
      ['state-machine'],
    );
  });

  test('renderInvariants shows a Critical Zones section', () => {
    const md = renderInvariants({
      danger: [],
      critical: [],
      state: [],
      cross: [],
      zones: [{ tag: 'money', globs: ['src/pay/**'], files: [], why: 'Money.' }],
    });
    assert.match(md, /### Critical Zones/);
    assert.match(md, /\*\*money\*\* — `src\/pay\/\*\*`/);
  });

  test('buildCriticalJson keeps manual zones and replaces detected ones', () => {
    const existing = {
      version: 1,
      requires: { propertyTests: true, runtimeInvariants: false },
      zones: [
        { tag: 'money', globs: ['lib/fx/**'], source: 'manual', why: 'FX' },
        { tag: 'auth', globs: ['old/**'], source: 'detected' },
      ],
    };
    const out = buildCriticalJson([{ tag: 'auth', globs: ['src/auth/**'], files: [], why: 'x' }], existing);
    assert.strictEqual(out.version, 1);
    assert.deepStrictEqual(out.requires, existing.requires);
    assert.deepStrictEqual(
      out.zones.map((z) => [z.tag, z.globs[0], z.source]),
      [
        ['money', 'lib/fx/**', 'manual'],
        ['auth', 'src/auth/**', 'detected'],
      ],
    );
  });

  test('onboard writes .rune/critical.json (and dry-run does not)', async () => {
    const root = scaffold(PROJECT);
    try {
      const dry = await runOnboardInvariants({ root, dryRun: true });
      assert.ok(dry.critical.tags.includes('money'));
      assert.throws(() => readFileSync(path.join(root, '.rune', 'critical.json')));
      await runOnboardInvariants({ root });
      const data = JSON.parse(readFileSync(path.join(root, '.rune', 'critical.json'), 'utf8'));
      assert.strictEqual(data.version, 1);
      assert.ok(data.zones.some((z) => z.tag === 'money' && z.source === 'detected'));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('critical zones — matching and reminder', () => {
  const critical = {
    requires: { propertyTests: true, runtimeInvariants: true },
    zones: [
      { tag: 'money', globs: ['src/payments/**'], files: [] },
      { tag: 'auth', globs: ['src/auth/**'], files: ['lib/session.js'] },
    ],
  };

  test('touchedZones matches globs and explicit files', () => {
    const t = touchedZones(critical, ['src/payments/a.js', 'lib/session.js', 'README.md']);
    assert.deepStrictEqual(
      t.map((z) => [z.tag, z.files]),
      [
        ['money', ['src/payments/a.js']],
        ['auth', ['lib/session.js']],
      ],
    );
    assert.deepStrictEqual(touchedZones(null, ['src/payments/a.js']), []);
  });

  test('pathsFromPorcelain handles renames, untracked and quotes', () => {
    assert.deepStrictEqual(
      pathsFromPorcelain([' M src/a.js', '?? src/new dir/', 'R  old.js -> src/payments/new.js', ' M "s p.js"']),
      ['src/a.js', 'src/new dir/', 'src/payments/new.js', 's p.js'],
    );
  });

  test('criticalReminder names the zones and what is required', () => {
    const msg = criticalReminder([{ tag: 'money', files: ['src/payments/a.js'] }], critical.requires);
    assert.match(msg, /critical zones/);
    assert.match(msg, /property-based test/);
    assert.match(msg, /runtime invariant/);
    assert.match(msg, /money: src\/payments\/a\.js/);
    assert.strictEqual(criticalReminder([], {}), '');
    assert.doesNotMatch(criticalReminder([{ tag: 'x', files: ['a'] }], { runtimeInvariants: false }), /runtime/);
  });

  test('loadCritical tolerates missing or broken files', () => {
    const root = scaffold({ '.rune/critical.json': '{not json' });
    try {
      assert.strictEqual(loadCritical(root), null);
      assert.strictEqual(loadCritical(path.join(root, 'nope')), null);
      writeFileSync(
        path.join(root, '.rune/critical.json'),
        JSON.stringify({ zones: [{ tag: 'a', globs: ['x/**'] }, { bad: 1 }] }),
      );
      assert.strictEqual(loadCritical(root).zones.length, 1);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('completion-gate adds the critical reminder when a zone is touched', () => {
    const root = scaffold({
      'src/payments/charge.js': 'export const a = 1;\n',
      '.rune/critical.json': JSON.stringify(critical),
    });
    try {
      const git = (...a) => execFileSync('git', a, { cwd: root, stdio: 'ignore' });
      git('init', '-q');
      git('-c', 'user.email=t@t', '-c', 'user.name=t', 'add', '-A');
      git('-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'init');
      writeFileSync(path.join(root, 'src/payments/charge.js'), 'export const a = 2;\n');
      const out = completionGate({}, root, { env: { ...process.env, RUNE_CHECKS: '0' } });
      assert.strictEqual(out.status, 0);
      const msg = JSON.parse(out.stdout).systemMessage;
      assert.match(msg, /uncommitted change/);
      assert.match(msg, /critical zones[\s\S]*money: src\/payments\/charge\.js/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
