'use strict';

// Hit parser for symbol-hits.
//
// The hook never owns the tool output, so nothing here re-emits it: the parser
// only decides whether a search payload contains trustworthy `file:line`
// records it can annotate. Truncated, oversized and unknown payloads resolve to
// null ("emit nothing"), never to a guess.

const { resolveInsideProject } = require('./project-path.cjs');

const MAX_TEXT_CHARS = 256 * 1024;
const MAX_LINES = 5000;
const MAX_HITS = 50;

const SEARCH_TOOL = /^grep$/i;
const SHELL_TOOL = /^(bash|shell_command|run_terminal_command|exec)$/i;
const SEARCH_COMMAND = /(^|[\s;&|()])(rg|grep)(\s|$)/;
// Line-number-ish flags. Heading blocks are only trusted when the command asked
// for line numbers: `rg --heading` without -n prints plain content lines, and a
// content line starting with `2024:` would otherwise become a hit at line 2024.
const LINE_NUMBER_FLAG = /(^|\s)(?:-n|--line-number|--vimgrep|--json|--context|-[ABC]\d?)(?=\s|=|$)/;
const ANSI = /\x1b\[[0-9;?]*[A-Za-z]/g;

/** Command string of a shell tool input (string or argv array). */
function commandText(toolInput) {
  if (!toolInput || typeof toolInput !== 'object') return '';
  const cmd = toolInput.command ?? toolInput.cmd ?? toolInput.input;
  if (typeof cmd === 'string') return cmd;
  if (Array.isArray(cmd)) return cmd.filter((part) => typeof part === 'string').join(' ');
  return '';
}

/** True when this tool call is a text search we understand. */
function isSearchTool(toolName, toolInput) {
  const name = typeof toolName === 'string' ? toolName.trim() : '';
  if (!name) return false;
  if (SEARCH_TOOL.test(name)) return true;
  if (SHELL_TOOL.test(name)) return SEARCH_COMMAND.test(commandText(toolInput));
  return false;
}

function finish(text) {
  if (typeof text !== 'string' || !text.trim()) return null;
  if (text.length > MAX_TEXT_CHARS) return { text: '', truncated: true };
  return { text, truncated: false };
}

/**
 * Model-visible text of a tool response, or null.
 * Accepts string | {stdout} | {output} | {content: string|[{type:'text',text}]}
 * | {toolResult: ...}. A truncation flag always wins over any text.
 *
 * @returns {{ text: string, truncated: boolean } | null}
 */
function toolResponseText(toolResponse, truncatedFlag) {
  if (truncatedFlag === true) return { text: '', truncated: true };

  let value = toolResponse;
  for (let depth = 0; depth < 3 && value && typeof value === 'object'; depth++) {
    if (value.truncated === true || value.is_truncated === true || value.interrupted === true) {
      return { text: '', truncated: true };
    }
    if (value.toolResult !== undefined) {
      value = value.toolResult;
      continue;
    }
    if (typeof value.stdout === 'string' && value.stdout.trim()) return finish(value.stdout);
    if (typeof value.output === 'string' && value.output.trim()) return finish(value.output);
    if (typeof value.content === 'string' && value.content.trim()) return finish(value.content);
    if (Array.isArray(value.content)) {
      const text = value.content
        .map((part) => (part && typeof part.text === 'string' ? part.text : ''))
        .filter(Boolean)
        .join('\n');
      const out = finish(text);
      if (out) return out;
    }
    break;
  }
  if (typeof value === 'string') return finish(value);
  return null;
}

/** Ignore notices that look like records but are not hits. */
function isNoise(line) {
  return /^(binary file .*match|rg: |grep: |error: |warning: )/i.test(line);
}

/** Length of a Windows drive (`C:`) or UNC (`\\\\`) prefix to skip. */
function drivePrefixLength(line) {
  if (/^[A-Za-z]:[\\/]/.test(line)) return 2;
  if (line.startsWith('\\\\')) return 2;
  return 0;
}

/**
 * Parse one line. Returns null when the line is not a record, otherwise
 * `{ hit }` where `hit` may be null (context line, outside project).
 */
function parseRecord(line, heading, projectRoot) {
  if (heading) {
    const m = /^\s*(\d+)([:-])/.exec(line);
    if (!m) return null;
    const lineNo = Number(m[1]);
    if (!lineNo || m[2] === '-') return { hit: null };
    return { hit: { file: heading, line: lineNo } };
  }

  const prefixLen = drivePrefixLength(line);
  const prefix = line.slice(0, prefixLen);
  const rest = line.slice(prefixLen);

  // A path may itself contain `:digits` (POSIX names) or a drive colon. Try
  // every `:LINE:` split and keep the longest path that resolves on disk.
  const re = /:(\d+)(?::\d+)?:/g;
  let best = null;
  let sawCandidate = false;
  let m;
  while ((m = re.exec(rest)) !== null) {
    sawCandidate = true;
    const file = resolveInsideProject(prefix + rest.slice(0, m.index), projectRoot);
    const lineNo = Number(m[1]);
    if (file && lineNo) best = { file, line: lineNo };
  }
  if (sawCandidate) return { hit: best };

  // Context record: path-12-text. Parsed to keep state, never a hit.
  if (/^(.*?)-\d+-/.test(rest)) return { hit: null };
  return null;
}

/**
 * Parse grep/rg text into hits, first-seen order, deduped on file:line.
 *
 * @returns {{ file: string, line: number }[]}
 */
function parseHitLines(text, { projectRoot, headingAllowed = true } = {}) {
  if (typeof text !== 'string' || !text.trim() || typeof projectRoot !== 'string') return [];

  const lines = text.replace(ANSI, '').split(/\r\n|\r|\n/);
  const limit = Math.min(lines.length, MAX_LINES);
  const hits = [];
  const seen = new Set();
  let heading = null;
  let misses = 0;

  for (let i = 0; i < limit; i++) {
    const raw = lines[i];
    if (!raw) {
      misses++;
      if (misses >= 2) heading = null;
      continue;
    }
    if (raw === '--') {
      heading = null;
      misses = 0;
      continue;
    }
    if (isNoise(raw)) continue;

    const record = parseRecord(raw, heading, projectRoot);
    if (record) {
      misses = 0;
      if (!record.hit) continue;
      const key = `${record.hit.file}:${record.hit.line}`;
      if (seen.has(key)) continue;
      seen.add(key);
      hits.push(record.hit);
      if (hits.length >= MAX_HITS) return hits;
      continue;
    }

    // A bare existing path followed by `NN:` / `NN-` opens a heading block, but
    // only when the command asked for line numbers.
    const next = lines[i + 1] ?? '';
    if (headingAllowed && /^\s*\d+[:-]/.test(next)) {
      const resolved = resolveInsideProject(raw.trim(), projectRoot);
      if (resolved) {
        heading = resolved;
        misses = 0;
        continue;
      }
    }

    misses++;
    if (misses >= 2) heading = null;
  }

  return hits;
}

/** True when the search output can carry line numbers (Grep tool or -n/-C/... flag). */
function wantsLineNumbers(toolName, toolInput) {
  const name = typeof toolName === 'string' ? toolName.trim() : '';
  if (SEARCH_TOOL.test(name)) return true;
  if (!SHELL_TOOL.test(name)) return false;
  const cmd = commandText(toolInput);
  return SEARCH_COMMAND.test(cmd) && LINE_NUMBER_FLAG.test(cmd);
}

/**
 * Hits of a PostToolUse event, or null when nothing should be emitted.
 *
 * @returns {{ file: string, line: number }[] | null}
 */
function parseSearchHits(event, { projectRoot } = {}) {
  if (!event || typeof event !== 'object' || typeof projectRoot !== 'string') return null;

  const toolName = event.tool_name ?? event.toolName ?? '';
  const toolInput = event.tool_input ?? event.toolInput ?? {};
  if (!isSearchTool(toolName, toolInput)) return null;

  const truncatedFlag = event.tool_response_truncated === true || event.truncated === true;
  const response = event.tool_response ?? event.toolResponse ?? event.tool_output;
  const extracted = toolResponseText(response, truncatedFlag);
  if (!extracted || extracted.truncated) return null;

  const hits = parseHitLines(extracted.text, { projectRoot, headingAllowed: wantsLineNumbers(toolName, toolInput) });
  return hits.length ? hits : null;
}

module.exports = { isSearchTool, toolResponseText, parseHitLines, parseSearchHits };
