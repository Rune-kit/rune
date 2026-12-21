'use strict';

// Scope resolver for symbol-hits (JS/TS/CJS/MJS only).
//
// The goal is precision, not recall: a definition is returned only when its
// range is computed from the real source and exactly one innermost symbol
// contains the hit. Anything doubtful resolves to null.
//
// Ranges are never taken from an index. They come from brace matching over
// MASKED source (comments, strings and regex literals blanked out), so a `}`
// inside a string cannot close a function early.

const fs = require('node:fs');
const { resolveInsideProject } = require('./project-path.cjs');

const MAX_FILE_BYTES = 1024 * 1024;
const MAX_LINE_CHARS = 5000;
const MAX_AVG_LINE_CHARS = 400;
const MAX_DEF_SPAN = 5000;
const MAX_DEFS = 2000;
const HEADER_SCAN_CHARS = 8000;
// V1 languages. A .py or .md inside the project must never be parsed with JS
// rules - a `def foo():` line can look like a method and produce a bogus label.
const SUPPORTED_EXT = /\.(?:js|mjs|cjs|jsx|ts|tsx|mts|cts)$/i;

const KEYWORDS = new Set([
  'if', 'for', 'while', 'switch', 'catch', 'with', 'return', 'else', 'do', 'try', 'finally',
  'new', 'typeof', 'delete', 'void', 'in', 'of', 'instanceof', 'function', 'class', 'const',
  'let', 'var', 'import', 'export', 'default', 'async', 'await', 'yield', 'throw', 'case',
  'break', 'continue', 'super', 'this', 'extends', 'implements',
]);

const REGEX_PREV = new Set('(,=:[!&|?{};+-*%~^<>'.split(''));
const REGEX_KEYWORDS = new Set([
  'return', 'typeof', 'case', 'in', 'of', 'new', 'delete', 'void', 'instanceof', 'yield',
  'await', 'else', 'do',
]);

/** True when a `/` at `i` starts a regex literal rather than a division. */
function looksLikeRegex(source, i) {
  let j = i - 1;
  while (j >= 0 && /\s/.test(source[j])) j--;
  if (j < 0) return true;
  const c = source[j];
  // `</div>` closes a JSX/HTML tag; it is not a regex.
  if (c === '<') return false;
  // `if (x) /re/` vs `(a + b) / c`: after `)`, a slash glued to the next char is
  // a regex; one followed by whitespace is division.
  if (c === ')') return i + 1 < source.length && !/\s/.test(source[i + 1]);
  if (REGEX_PREV.has(c)) return true;
  if (!/[\w$]/.test(c)) return false;
  let k = j;
  while (k >= 0 && /[\w$]/.test(source[k])) k--;
  return REGEX_KEYWORDS.has(source.slice(k + 1, j + 1));
}

/**
 * Blank out comments, strings and regex literals; keep length and newlines.
 * A template literal is masked whole, including `${...}` (documented v1 limit).
 *
 * @param {string} source
 * @returns {string} same length as source
 */
function maskSource(source) {
  if (typeof source !== 'string' || !source) return '';
  const out = source.split('');
  const n = source.length;
  const stack = [];
  let state = 'code';
  let quote = '';
  let inClass = false;

  for (let i = 0; i < n; i++) {
    const c = source[i];
    const next = source[i + 1];

    if (state === 'code') {
      if (c === '/' && next === '/') {
        out[i] = ' ';
        out[i + 1] = ' ';
        i++;
        state = 'line';
      } else if (c === '/' && next === '*') {
        out[i] = ' ';
        out[i + 1] = ' ';
        i++;
        state = 'block';
      } else if (c === "'" || c === '"') {
        out[i] = ' ';
        quote = c;
        state = 'string';
      } else if (c === '`') {
        out[i] = ' ';
        stack.push({ kind: 'template' });
        state = 'template';
      } else if (c === '/' && looksLikeRegex(source, i)) {
        out[i] = ' ';
        inClass = false;
        state = 'regex';
      } else if (stack.length && stack[stack.length - 1].kind === 'interp') {
        // Inside `${...}`: count braces so the matching `}` returns to the
        // template instead of closing it early.
        const top = stack[stack.length - 1];
        if (c === '{') top.braces++;
        else if (c === '}') {
          if (top.braces === 0) {
            stack.pop();
            out[i] = ' ';
            state = 'template';
          } else {
            top.braces--;
          }
        }
      }
      continue;
    }

    if (state === 'template') {
      if (c === '\\') {
        out[i] = ' ';
        if (i + 1 < n && source[i + 1] !== '\n') {
          out[i + 1] = ' ';
          i++;
        }
      } else if (c === '`') {
        out[i] = ' ';
        stack.pop();
        state = 'code';
      } else if (c === '$' && next === '{') {
        out[i] = ' ';
        out[i + 1] = ' ';
        i++;
        stack.push({ kind: 'interp', braces: 0 });
        state = 'code';
      } else if (c !== '\n') {
        out[i] = ' ';
      }
      continue;
    }

    if (state === 'line') {
      if (c === '\n') state = 'code';
      else out[i] = ' ';
      continue;
    }

    if (state === 'block') {
      if (c === '*' && next === '/') {
        out[i] = ' ';
        out[i + 1] = ' ';
        i++;
        state = 'code';
      } else if (c !== '\n') {
        out[i] = ' ';
      }
      continue;
    }

    if (state === 'string') {
      if (c === '\\') {
        out[i] = ' ';
        if (i + 1 < n && source[i + 1] !== '\n') {
          out[i + 1] = ' ';
          i++;
        }
      } else if (c === quote) {
        out[i] = ' ';
        quote = '';
        state = 'code';
      } else if (c === '\n' && quote !== '`') {
        // Unterminated single-line string: recover instead of masking the rest.
        state = 'code';
        quote = '';
      } else {
        out[i] = ' ';
      }
      continue;
    }

    // regex
    if (c === '\\') {
      out[i] = ' ';
      if (i + 1 < n) {
        out[i + 1] = ' ';
        i++;
      }
    } else if (c === '[') {
      inClass = true;
      out[i] = ' ';
    } else if (c === ']') {
      inClass = false;
      out[i] = ' ';
    } else if (c === '/' && !inClass) {
      out[i] = ' ';
      state = 'code';
    } else if (c === '\n') {
      state = 'code';
    } else {
      out[i] = ' ';
    }
  }
  return out.join('');
}

function lineStarts(source) {
  const starts = [0];
  for (let i = 0; i < source.length; i++) if (source[i] === '\n') starts.push(i + 1);
  return starts;
}

/** 1-based line of a byte/char offset. */
function lineAt(starts, index) {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= index) lo = mid;
    else hi = mid - 1;
  }
  return lo + 1;
}

/** Index of the `}` matching the `{` at open, or -1. */
function matchBrace(masked, open) {
  let depth = 0;
  for (let i = open; i < masked.length; i++) {
    if (masked[i] === '{') depth++;
    else if (masked[i] === '}') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/**
 * Range of the definition whose header starts at `from`.
 * `{` at paren depth 0 opens a block body; `;` before it means a declaration
 * (TS overload signature) unless an arrow was seen (expression body).
 */
function findRange(masked, starts, from) {
  let paren = 0;
  let sawArrow = false;
  let passedParams = false;
  let returnType = false;
  const limit = Math.min(masked.length, from + HEADER_SCAN_CHARS);
  for (let i = from; i < limit; i++) {
    const c = masked[i];
    if (c === '(' || c === '[') {
      paren++;
    } else if (c === ')' || c === ']') {
      paren = Math.max(0, paren - 1);
      if (c === ')' && paren === 0) passedParams = true;
    } else if (c === '=' && masked[i + 1] === '>' && paren === 0) {
      sawArrow = true;
      returnType = false;
    } else if (c === ':' && paren === 0 && passedParams) {
      returnType = true;
    } else if (paren === 0 && c === '{') {
      const close = matchBrace(masked, i);
      if (close < 0) return null;
      // After a return type, `{...}` may be the type itself (`(): {x: number} {`
      // or `Promise<{id: string}> {`). Keep scanning when the next significant
      // char says the header continues.
      if (returnType) {
        let k = close + 1;
        while (k < masked.length && /\s/.test(masked[k])) k++;
        if (masked[k] && '{|&>,;)=]'.includes(masked[k])) {
          i = close;
          continue;
        }
      }
      return { start: lineAt(starts, from), end: lineAt(starts, close) };
    } else if (paren === 0 && c === ';') {
      return sawArrow ? { start: lineAt(starts, from), end: lineAt(starts, i) } : null;
    } else if (c === '\n' && sawArrow && paren === 0) {
      // ASI: an expression-bodied arrow ends at the line break unless the next
      // line obviously continues the expression.
      const nextLine = masked.slice(i + 1).split('\n')[0].trimStart();
      if (!/^[.)\]},;:?+\-*/%&|^<>=]/.test(nextLine)) {
        return { start: lineAt(starts, from), end: lineAt(starts, i) };
      }
    }
  }
  return null;
}

const PATTERNS = [
  { kind: 'function', re: /(?<![\w$])function\s+([A-Za-z_$][\w$]*)\s*(?:<[^>]*>)?\s*\(/gm },
  { kind: 'class', re: /(?<![\w$])class\s+([A-Za-z_$][\w$]*)/gm },
  {
    kind: 'arrow',
    re: /(?<![\w$])(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s+)?(?:function\s*\(|\([^)]*\)\s*(?::[^=;]*)?=>|[A-Za-z_$][\w$]*\s*=>)/gm,
  },
  {
    // `[ \t]`, never `\s`: `^\s*` lets a blank line before the method join the
    // match, shifting the recorded start one line up.
    kind: 'method',
    re: /^[ \t]*(?:static[ \t]+|async[ \t]+|get[ \t]+|set[ \t]+|\*[ \t]*)*([A-Za-z_$][\w$]*)[ \t]*\([^;{}]*\)[ \t]*(?::[^;{}]*)?\{/gm,
  },
  {
    kind: 'arrow',
    re: /^[ \t]*(?:static[ \t]+)?([A-Za-z_$][\w$]*)[ \t]*=[ \t]*(?:async[ \t]*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)[ \t]*=>/gm,
  },
];

/**
 * Definitions of one JS/TS source, sorted by start, parents assigned by
 * strict containment.
 *
 * @returns {{ name: string, kind: string, start: number, end: number, parent: number|null }[]}
 */
function buildOutline(source) {
  if (typeof source !== 'string' || !source) return [];
  const masked = maskSource(source);
  const starts = lineStarts(masked);

  const raw = [];
  for (const { kind, re } of PATTERNS) {
    for (const m of masked.matchAll(re)) {
      const name = m[1];
      if (!name) continue;
      if (kind === 'method' && KEYWORDS.has(name)) continue;
      const range = findRange(masked, starts, m.index);
      if (!range) continue;
      if (range.end < range.start || range.end - range.start > MAX_DEF_SPAN) continue;
      raw.push({ name, kind, start: range.start, end: range.end, parent: null });
    }
  }

  // Same header can be matched by two patterns (arrow assignment + class field).
  const seen = new Set();
  const defs = raw
    .filter((d) => {
      const key = `${d.start}:${d.end}:${d.name}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => a.start - b.start || b.end - a.end || a.name.localeCompare(b.name));

  // A file with thousands of definitions is generated/minified; one bad file
  // must not turn into seconds of synchronous work inside a hook.
  if (defs.length > MAX_DEFS) return Object.freeze([]);

  const open = [];
  for (let i = 0; i < defs.length; i++) {
    const d = defs[i];
    while (open.length && defs[open[open.length - 1]].end < d.start) open.pop();
    d.parent = null;
    // Walk down the open ranges: an overlapping sibling can sit on top of the
    // real container, and the stack is shallow in normal code.
    for (let k = open.length - 1; k >= 0; k--) {
      const p = defs[open[k]];
      if (p.end >= d.end && p.end - p.start > d.end - d.start) {
        d.parent = open[k];
        break;
      }
    }
    open.push(i);
  }
  for (const d of defs) Object.freeze(d);
  return Object.freeze(defs);
}

function depthOf(outline, def) {
  let depth = 0;
  let cur = def;
  const seen = new Set();
  while (cur && cur.parent !== null && !seen.has(cur)) {
    seen.add(cur);
    cur = outline[cur.parent];
    depth++;
  }
  return depth;
}

/**
 * Innermost definition containing `line`, or null when none or ambiguous.
 *
 * @returns {{ name: string, qualified: string, kind: string, start: number, end: number } | null}
 */
function resolveEnclosing(outline, line) {
  if (!Array.isArray(outline) || !Number.isFinite(line)) return null;

  let best = null;
  let bestDepth = -1;
  let tie = false;
  for (const def of outline) {
    if (def.start > line || def.end < line) continue;
    const depth = depthOf(outline, def);
    if (depth > bestDepth) {
      best = def;
      bestDepth = depth;
      tie = false;
    } else if (depth === bestDepth) {
      tie = true;
    }
  }
  if (!best || tie) return null;

  const chain = [];
  let cur = best;
  const seen = new Set();
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    chain.unshift(cur.name);
    cur = cur.parent === null ? null : outline[cur.parent];
  }
  return {
    name: best.name,
    qualified: chain.slice(-3).join('::'),
    kind: best.kind,
    start: best.start,
    end: best.end,
  };
}

function isParsable(source) {
  const lines = source.split(/\r?\n/);
  let total = 0;
  for (const line of lines) {
    if (line.length > MAX_LINE_CHARS) return false;
    total += line.length;
  }
  return lines.length === 0 || total / lines.length <= MAX_AVG_LINE_CHARS;
}

/**
 * LRU cache of outlines keyed by resolved path, invalidated by mtime+size.
 *
 * @param {{ max?: number, projectRoot?: string }} [options]
 */
function createOutlineCache({ max = 200, projectRoot = process.cwd() } = {}) {
  const entries = new Map();
  return {
    get(file) {
      const resolved = resolveInsideProject(file, projectRoot);
      if (!resolved || !SUPPORTED_EXT.test(resolved)) return null;

      let stat;
      try {
        stat = fs.statSync(resolved);
      } catch {
        entries.delete(resolved);
        return null;
      }

      const cached = entries.get(resolved);
      if (cached && cached.mtimeMs === stat.mtimeMs && cached.ctimeMs === stat.ctimeMs && cached.size === stat.size) {
        entries.delete(resolved);
        entries.set(resolved, cached);
        return cached.outline;
      }

      if (stat.size > MAX_FILE_BYTES) {
        entries.delete(resolved);
        return null;
      }
      let source;
      try {
        source = fs.readFileSync(resolved, 'utf8');
      } catch {
        entries.delete(resolved);
        return null;
      }
      if (!isParsable(source)) {
        entries.delete(resolved);
        return null;
      }

      const outline = Object.freeze(buildOutline(source));
      entries.delete(resolved);
      entries.set(resolved, { mtimeMs: stat.mtimeMs, ctimeMs: stat.ctimeMs, size: stat.size, outline });
      while (entries.size > max) entries.delete(entries.keys().next().value);
      return outline;
    },
  };
}

module.exports = { maskSource, buildOutline, resolveEnclosing, createOutlineCache };
