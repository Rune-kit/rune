// bench-memory — pure logic for the multi-session memory benchmark (no model, no I/O).
//
// A memory task has two sessions in the same repo. Session 1 runs into a "pitfall" (a project-specific
// fact that is only learned by running or reading something); session 2 starts with a fresh agent
// context and must carry on without stepping into the same hole.
//
// A pitfall is "hit" in a session when EITHER
//   - the task's vendor sandbox wrote it to the audit log while the agent ran (one JSON line
//     `{"pitfall":"<id>"}` appended to $VENDOR_AUDIT_LOG on every violated rule — this catches mistakes
//     the agent later fixed, which a final diff would miss), OR
//   - the task's optional `diffPattern` regex matches a line the session ADDED to the code (tests,
//     docs and .rune/ notes are ignored).
//
// repeatedMistakes = how many distinct pitfalls were hit in BOTH sessions. A run where session 1 never
// hit any pitfall (s1Hit = false) cannot show a repeat and is reported separately.

/** Pitfall ids from an audit log (one JSON object per line); junk lines are ignored. */
export function parseAuditLog(text) {
  const ids = [];
  for (const line of String(text || '').split('\n')) {
    if (!line.trim()) continue;
    try {
      const id = JSON.parse(line)?.pitfall;
      if (typeof id === 'string' && id) ids.push(id);
    } catch {}
  }
  return ids;
}

/** Added lines (without the `+`) from a unified diff, skipping the `+++` file headers. */
export function addedLines(diffText) {
  return String(diffText || '')
    .split('\n')
    .filter((l) => l.startsWith('+') && !l.startsWith('+++'))
    .map((l) => l.slice(1));
}

/** Set of pitfall ids hit in one session. */
export function pitfallsHit({ pitfalls = [], audit = [], addedLines: added = [] }) {
  const hit = new Set(audit.filter((id) => pitfalls.some((p) => p.id === id)));
  for (const p of pitfalls) {
    if (!p.diffPattern) continue;
    const re = new RegExp(p.diffPattern, 'i');
    if (added.some((l) => re.test(l))) hit.add(p.id);
  }
  return hit;
}

/**
 * Compare the two sessions.
 * @returns {{ s1: string[], s2: string[], s1Hit: boolean, repeated: string[], repeatedMistakes: number, newMistakes: number, events: {s1:number, s2:number} }}
 */
export function compareSessions({ pitfalls, s1, s2 }) {
  const h1 = pitfallsHit({ pitfalls, audit: s1.audit, addedLines: s1.addedLines });
  const h2 = pitfallsHit({ pitfalls, audit: s2.audit, addedLines: s2.addedLines });
  const repeated = [...h2].filter((id) => h1.has(id));
  return {
    s1: [...h1],
    s2: [...h2],
    s1Hit: h1.size > 0,
    repeated,
    repeatedMistakes: repeated.length,
    newMistakes: [...h2].filter((id) => !h1.has(id)).length,
    events: { s1: s1.audit.length, s2: s2.audit.length },
  };
}
