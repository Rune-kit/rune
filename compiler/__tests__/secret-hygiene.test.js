import assert from 'node:assert';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';
import {
  isRuneStatePath,
  redactText,
  scanRuneStateFile,
  scanText,
} from '../lib/secret-hygiene.js';

let dir;
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'rune-secret-'));
});
afterEach(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
});

const SAMPLES = {
  'pem-private-key': '-----BEGIN RSA PRIVATE KEY-----\nMIIEpAIBAAKCAQEA\n-----END RSA PRIVATE KEY-----',
  'aws-access-key': 'AKIAIOSFODNN7EXAMPLE',
  'github-token': `ghp_${'a'.repeat(36)}`,
  'slack-token': 'xoxb-123456789012-abcdefghijkl',
  'sk-key': `sk-${'aB3_'.repeat(8)}`,
  'google-api-key': `AIza${'A'.repeat(35)}`,
  'bearer-token': 'Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.c2lnbmF0dXJl',
};

describe('scanText', () => {
  for (const [id, sample] of Object.entries(SAMPLES)) {
    test(`detects ${id}`, () => {
      const findings = scanText(`line one\n${sample}\nline three`);
      const hit = findings.find((f) => f.id === id);
      assert.ok(hit, `expected ${id}, got ${findings.map((f) => f.id).join(', ')}`);
      assert.strictEqual(hit.severity, 'high');
      assert.strictEqual(hit.line, 2);
    });
  }

  test('never returns the full secret in the excerpt and keeps the redacted shape', () => {
    for (const sample of Object.values(SAMPLES)) {
      for (const finding of scanText(sample)) {
        assert.ok(!finding.excerpt.includes(sample), 'excerpt must not contain the full secret');
        assert.ok(finding.excerpt.length <= 64);
        assert.match(finding.excerpt, /^.{0,4}…(?:.{0,2})?$/, 'excerpt is first-4 + last-2 only');
      }
    }
  });

  test('clean text returns no findings', () => {
    assert.deepStrictEqual(scanText('# Notes\n\nRun npm test before shipping.\n'), []);
  });

  test('flags a password assignment as medium', () => {
    const [hit] = scanText('password = "hunter2hunter2"');
    assert.strictEqual(hit.id, 'secret-assignment');
    assert.strictEqual(hit.severity, 'medium');
  });

  test('assignment rule is case-insensitive and matches token suffixes', () => {
    assert.strictEqual(scanText('ACCESS_TOKEN=abcd1234efgh')[0]?.id, 'secret-assignment');
    assert.strictEqual(scanText('client_secret: abcd1234efgh')[0]?.id, 'secret-assignment');
  });

  test('assignment rule ignores paths, env placeholders and redacted markers', () => {
    for (const text of ['token = /home/user/x', 'token = ${env:RUNE_KEY}', 'token = [REDACTED:github-token]']) {
      assert.ok(!scanText(text).some((f) => f.id === 'secret-assignment'), text);
    }
  });

  test('entropy rule accepts mixed-class blobs and rejects hex hashes', () => {
    assert.ok(scanText('x aB3'.repeat(1) + 'aB3_' + 'x'.repeat(30)).some((f) => f.id === 'high-entropy'));
    assert.ok(!scanText('0123456789abcdef0123456789abcdef01234567').some((f) => f.id === 'high-entropy'));
  });

  test('reports CRLF line numbers correctly', () => {
    const findings = scanText(`ok\r\nok\r\nAKIAIOSFODNN7EXAMPLE\r\n`);
    assert.strictEqual(findings[0].line, 3);
  });

  test('does not double-report overlapping matches and prefers the specific rule', () => {
    const findings = scanText(`Bearer sk-${'a'.repeat(24)}`);
    assert.strictEqual(findings.length, 1);
    assert.strictEqual(findings[0].id, 'bearer-token');
  });
});

describe('redactText', () => {
  test('replaces every detected secret and keeps the rest', () => {
    const text = `before ${SAMPLES['aws-access-key']} after`;
    const cleaned = redactText(text);
    assert.ok(!cleaned.includes(SAMPLES['aws-access-key']));
    assert.match(cleaned, /^before \[REDACTED:aws-access-key\] after$/);
  });

  test('leaves rejected entropy candidates alone', () => {
    const hex = '0123456789abcdef0123456789abcdef01234567';
    assert.strictEqual(redactText(hex), hex);
  });
});

describe('isRuneStatePath', () => {
  test('true only inside <cwd>/.rune', () => {
    const cwd = path.join(dir, 'project');
    assert.strictEqual(isRuneStatePath(path.join(cwd, '.rune', 'memory.md'), cwd), true);
    assert.strictEqual(isRuneStatePath(path.join(cwd, '.rune', 'deep', 'x.json'), cwd), true);
    assert.strictEqual(isRuneStatePath(path.join(cwd, 'docs', 'a.md'), cwd), false);
    assert.strictEqual(isRuneStatePath(path.join(cwd, '..', 'other', '.rune', 'x.md'), cwd), false);
  });
});

describe('scanRuneStateFile', () => {
  test('scans a written .rune file and skips paths outside it', async () => {
    const project = path.join(dir, 'project');
    const inside = path.join(project, '.rune', 'memory.md');
    await mkdir(path.dirname(inside), { recursive: true });
    await writeFile(inside, `token: ${SAMPLES['github-token']}\n`);
    const outside = path.join(project, 'docs', 'note.md');
    await mkdir(path.dirname(outside), { recursive: true });
    await writeFile(outside, `token: ${SAMPLES['github-token']}\n`);

    const hit = scanRuneStateFile(inside, project);
    assert.strictEqual(hit.skipped, false);
    assert.strictEqual(hit.findings[0].id, 'github-token');

    assert.deepStrictEqual(scanRuneStateFile(outside, project), {
      path: outside,
      skipped: true,
      truncated: false,
      findings: [],
    });
  });

  test('truncates at 2 MB and reports it', async () => {
    const project = path.join(dir, 'project');
    const file = path.join(project, '.rune', 'big.md');
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, `${'a'.repeat(2 * 1024 * 1024 + 10)}\nghp_${'a'.repeat(36)}\n`);
    const res = scanRuneStateFile(file, project);
    assert.strictEqual(res.truncated, true);
    assert.ok(!res.findings.some((f) => f.id === 'github-token'));
  });

  test('rejects traversal and absolute paths outside .rune', () => {
    const project = path.join(dir, 'project');
    assert.strictEqual(scanRuneStateFile(path.join(project, '.rune', '..', 'escape.md'), project).skipped, true);
    assert.strictEqual(scanRuneStateFile(path.join(dir, 'elsewhere.md'), project).skipped, true);
  });

  test('does not follow a symlink out of .rune', async (t) => {
    const project = path.join(dir, 'project');
    const runeDir = path.join(project, '.rune');
    await mkdir(runeDir, { recursive: true });
    const outside = path.join(dir, 'outside.md');
    await writeFile(outside, `token: ${SAMPLES['github-token']}\n`);
    const link = path.join(runeDir, 'link.md');
    try {
      await symlink(outside, link, 'file');
    } catch {
      t.skip('symlinks need developer mode on Windows');
      return;
    }
    assert.strictEqual(scanRuneStateFile(link, project).skipped, true);
  });

  test('skips missing files and binary files', async () => {
    const project = path.join(dir, 'project');
    await mkdir(path.join(project, '.rune'), { recursive: true });
    assert.strictEqual(scanRuneStateFile(path.join(project, '.rune', 'nope.md'), project).skipped, true);

    const binary = path.join(project, '.rune', 'blob.bin');
    await writeFile(binary, Buffer.from([0, 1, 2, 3, 0, 65, 66]));
    assert.strictEqual(scanRuneStateFile(binary, project).skipped, true);
  });
});
