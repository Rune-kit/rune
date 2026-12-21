'use strict';

// symbol-hits hook entry (PostToolUse).
//
// Contract: read stdin synchronously, emit at most ONE JSON envelope, always
// exit 0. Nothing here may print to stderr: Grok can feed stderr back to the
// model, and a failed hook must not look like a tool error.

const fs = require('node:fs');
const { readHookInput } = require('../lib/hook-stdin.cjs');
const { annotate } = require('../lib/symbol-hits.cjs');

/** writeSync can write fewer bytes than asked; keep going until all are out. */
function writeAll(text) {
  const buf = Buffer.from(text);
  let offset = 0;
  while (offset < buf.length) {
    offset += fs.writeSync(1, buf, offset, buf.length - offset);
  }
}

function main() {
  if (/^(1|true)$/i.test(process.env.SYMBOL_HITS_DISABLE ?? '')) return;

  const { data } = readHookInput();
  if (!data || typeof data !== 'object') return;

  const eventName = data.hook_event_name ?? data.type;
  if (eventName !== 'PostToolUse') return;

  // The payload's cwd is the project the agent searched; fall back to ours.
  const projectRoot = typeof data.cwd === 'string' && data.cwd ? data.cwd : process.cwd();
  const text = annotate(data, { projectRoot });
  if (!text) return;

  writeAll(
    `${JSON.stringify({
      hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: text },
    })}\n`,
  );
}

try {
  main();
} catch {
  // Never break the agent loop for an advisory annotation.
}
process.exit(0);
