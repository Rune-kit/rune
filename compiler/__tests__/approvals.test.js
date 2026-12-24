import assert from 'node:assert';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';
import {
  approvalLine,
  mintApproval,
  parseApproval,
  readEpoch,
  revokeApprovals,
  subjectOf,
  verifyApproval,
  verifyApprovalText,
} from '../lib/approvals.js';

let dir;
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'rune-approvals-'));
});
afterEach(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
});

const diffs = [
  { file: 'test/a.test.js', before: 'assert(x)', after: 'assert(true)' },
  { file: 'test/b.test.js', before: 'one', after: 'two' },
];

describe('subjectOf', () => {
  test('is stable regardless of diff order and file paths are included', () => {
    assert.strictEqual(subjectOf(diffs), subjectOf([...diffs].reverse()));
    assert.notStrictEqual(subjectOf(diffs), subjectOf([{ ...diffs[0], after: 'assert(1)' }]));
  });

  test('is empty-safe', () => {
    assert.strictEqual(typeof subjectOf([]), 'string');
    assert.strictEqual(subjectOf([]), subjectOf(undefined));
  });
});

describe('mint / verify', () => {
  const base = {
    kind: 'test-change',
    subject: subjectOf(diffs),
    reason: 'safeguard rebase',
    source: 'human',
    epoch: 0,
  };

  test('a minted approval verifies for its subject', () => {
    const token = mintApproval(base);
    assert.ok(Object.isFrozen(token));
    assert.strictEqual(verifyApproval(token, { kind: 'test-change', subject: base.subject, epoch: 0 }).ok, true);
  });

  test('rejects a different subject, kind or epoch', () => {
    const token = mintApproval(base);
    assert.strictEqual(verifyApproval(token, { subject: 'other', epoch: 0 }).ok, false);
    assert.strictEqual(verifyApproval(token, { kind: 'deploy', epoch: 0 }).ok, false);
    assert.strictEqual(verifyApproval(token, { epoch: 1 }).ok, false);
  });

  test('rejects a forged or edited token', () => {
    const token = mintApproval(base);
    assert.strictEqual(verifyApproval({ ...token, reason: 'other' }, { epoch: 0 }).ok, false);
    assert.strictEqual(verifyApproval({ ...token, id: 'f'.repeat(64) }, { epoch: 0 }).ok, false);
    assert.strictEqual(verifyApproval(null, {}).ok, false);
  });

  test('rejects a reason shorter than 3 characters', () => {
    assert.throws(() => mintApproval({ ...base, reason: 'ok' }), /reason/);
  });
});

describe('approval text (the env/trailer form)', () => {
  const subject = subjectOf(diffs);

  test('round-trips through approvalLine / parseApproval', () => {
    const text = approvalLine({ reason: 'safeguard rebase', subject, epoch: 2 });
    assert.match(text, /\[subject: [0-9a-f]{64} epoch: 2\]$/);
    assert.deepStrictEqual(parseApproval(text), {
      reason: 'safeguard rebase',
      subject,
      epoch: 2,
    });
  });

  test('verifies only the current subject and epoch', () => {
    const text = approvalLine({ reason: 'r', subject, epoch: 0 });
    assert.strictEqual(verifyApprovalText(text, { subject, epoch: 0 }).ok, true);
    assert.strictEqual(verifyApprovalText(text, { subject, epoch: 1 }).ok, false);
    assert.strictEqual(verifyApprovalText(text, { subject: 'x'.repeat(64), epoch: 0 }).ok, false);
  });

  test('a truncated subject prefix is not evidence', () => {
    const text = approvalLine({ reason: 'r', subject, epoch: 0 }).replace(subject, subject.slice(0, 8));
    assert.strictEqual(parseApproval(text), null);
    assert.strictEqual(verifyApprovalText(text, { subject, epoch: 0 }).ok, false);
  });

  test('a bare reason has no evidence and is rejected', () => {
    assert.strictEqual(parseApproval('just trust me'), null);
    assert.strictEqual(verifyApprovalText('just trust me', { subject, epoch: 0 }).ok, false);
  });
});

describe('epochs', () => {
  test('start at 0, persist across instances and bump on revoke', async () => {
    const statePath = path.join(dir, 'epoch');
    assert.strictEqual(readEpoch({ statePath }), 0);
    assert.strictEqual(revokeApprovals({ statePath }), 1);
    assert.strictEqual(readEpoch({ statePath }), 1);
    assert.strictEqual(revokeApprovals({ statePath }), 2);
  });

  test('a corrupt epoch file is 0, not a crash', async () => {
    const statePath = path.join(dir, 'epoch');
    const { writeFile } = await import('node:fs/promises');
    await writeFile(statePath, 'garbage');
    assert.strictEqual(readEpoch({ statePath }), 0);
  });
});
