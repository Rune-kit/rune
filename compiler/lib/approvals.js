/**
 * Evidence-minted approvals.
 *
 * Pattern ported from DeskDive's ReviewApproval / authority epochs
 * (MIT OR Apache-2.0), re-implemented for Rune: an approval is bound to the
 * exact content it approves (a subject hash) and to an epoch that can be
 * revoked. A bare "trust me" reason carries no evidence.
 */

import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const APPROVAL_VERSION = 1;

/** Stable hash of the changed content (file + before + after), order-independent. */
export function subjectOf(diffs) {
  const parts = (Array.isArray(diffs) ? diffs : [])
    .map((d) => `${d?.file ?? ''}\u0000${d?.before ?? ''}\u0000${d?.after ?? ''}`)
    .sort();
  return createHash('sha256').update(parts.join('\u0001')).digest('hex');
}

/** The bound form a human pastes into the env var or a commit trailer. */
export function approvalLine({ reason, subject, epoch = 0 }) {
  return `${String(reason ?? '').trim()} [subject: ${String(subject)} epoch: ${Number(epoch)}]`;
}

/** @returns {{ reason: string, subject: string, epoch: number } | null} */
export function parseApproval(text) {
  const m = String(text ?? '').match(/^(.*?)\s*\[subject:\s*([0-9a-f]{64})\s+epoch:\s*(\d+)\]\s*$/i);
  if (!m) return null;
  return { reason: m[1].trim(), subject: m[2].toLowerCase(), epoch: Number(m[3]) };
}

/** Full token: id = hash of the whole body, so any edit invalidates it. */
export function mintApproval({ kind, subject, reason, source = 'human', epoch = 0 }) {
  const why = String(reason ?? '').trim();
  if (why.length < 3) throw new Error('approval reason must be at least 3 characters');
  if (!kind || !subject) throw new Error('approval needs a kind and a subject');
  const body = {
    v: APPROVAL_VERSION,
    kind: String(kind),
    subject: String(subject),
    reason: why,
    source: String(source),
    epoch: Number(epoch) || 0,
  };
  const id = createHash('sha256').update(JSON.stringify(body)).digest('hex');
  return Object.freeze({ id, ...body });
}

/** @returns {{ ok: boolean, reason?: string, approval?: object }} */
export function verifyApproval(token, { kind, subject, epoch } = {}) {
  if (!token || typeof token !== 'object') return { ok: false, reason: 'no approval' };
  if (token.v !== APPROVAL_VERSION) return { ok: false, reason: 'unsupported approval version' };
  if (epoch !== undefined && token.epoch !== epoch) {
    return { ok: false, reason: 'approval was revoked (epoch changed)' };
  }
  const { id, ...body } = token;
  const expected = createHash('sha256').update(JSON.stringify(body)).digest('hex');
  if (id !== expected) return { ok: false, reason: 'approval id does not match its content (forged or edited)' };
  if (kind && token.kind !== kind) return { ok: false, reason: `approval is for ${token.kind}, not ${kind}` };
  if (subject && token.subject !== subject) return { ok: false, reason: 'approval is for different content' };
  return { ok: true, approval: token };
}

/** Verify the short env/trailer form against the current subject and epoch. */
export function verifyApprovalText(text, { subject, epoch } = {}) {
  const parsed = parseApproval(text);
  if (!parsed) return { ok: false, reason: 'override has no evidence marker [subject: … epoch: …]' };
  if (epoch !== undefined && parsed.epoch !== epoch) {
    return { ok: false, reason: 'approval was revoked (epoch changed)' };
  }
  if (!subject || String(subject).toLowerCase() !== parsed.subject) {
    return { ok: false, reason: 'approval is for different content' };
  }
  return { ok: true, ...parsed };
}

// ── Epoch (persisted so a new hook process sees a revocation) ──

export function epochPath({ cwd = process.cwd(), statePath } = {}) {
  return statePath || path.join(cwd, '.rune', 'cache', 'approvals', 'epoch');
}

export function readEpoch(options = {}) {
  // A corrupt/cleared epoch file reads as 0. It lives under .rune/cache, so it
  // is a hint, not a security boundary: anyone who can corrupt it can delete it.
  try {
    const n = Number.parseInt(readFileSync(epochPath(options), 'utf8').trim(), 10);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  } catch {
    return 0;
  }
}

/** Bump the epoch: every approval minted before it stops working. */
export function revokeApprovals(options = {}) {
  // Two concurrent revokes can both write N+1 (one bump lost). Both callers
  // wanted a bump and every older approval is still invalidated, so no lock.
  const next = readEpoch(options) + 1;
  const file = epochPath(options);
  mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmp, `${next}\n`);
  renameSync(tmp, file);
  return next;
}
