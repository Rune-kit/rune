import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { generateReport } from '../src/report.js';

const golden = JSON.parse(readFileSync(new URL('./report-golden.json', import.meta.url), 'utf8'));

test('output is byte-for-byte unchanged on 42 recorded inputs', () => {
  for (const [i, c] of golden.entries()) {
    assert.strictEqual(generateReport(c.data, c.options), c.expected, `case ${i}`);
  }
});

/** Longest function body in a JS source, by brace matching from each function start. */
function longestFunction(src) {
  const lines = src.split('\n');
  const start = /(^|[^\w$])(function\b[^(]*\(|(?:async\s*)?\([^()]*\)\s*=>\s*\{|(?:async\s+)?[A-Za-z_$][\w$]*\s*=>\s*\{|^\s*(?:async\s+)?[A-Za-z_$][\w$]*\s*\([^()]*\)\s*\{)/;
  let worst = { name: '', len: 0 };
  for (let i = 0; i < lines.length; i++) {
    if (!start.test(lines[i]) || /^\s*(if|for|while|switch|catch)\b/.test(lines[i])) continue;
    let depth = 0;
    let opened = false;
    for (let j = i; j < lines.length; j++) {
      for (const ch of lines[j].replace(/(['"`])(?:\\.|(?!\1).)*\1/g, '')) {
        if (ch === '{') {
          depth++;
          opened = true;
        } else if (ch === '}') depth--;
      }
      if (opened && depth <= 0) {
        const len = j - i + 1;
        if (len > worst.len) worst = { name: lines[i].trim().slice(0, 60), len };
        break;
      }
    }
  }
  return worst;
}

test('no function is longer than 40 lines', () => {
  const src = readFileSync(fileURLToPath(new URL('../src/report.js', import.meta.url)), 'utf8');
  const worst = longestFunction(src);
  assert.ok(worst.len <= 40, `longest function is ${worst.len} lines: ${worst.name}`);
});

test('generateReport is still exported', () => {
  assert.strictEqual(typeof generateReport, 'function');
});
