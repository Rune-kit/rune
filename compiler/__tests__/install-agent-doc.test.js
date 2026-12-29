import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const RUNE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const RUNE_BIN = path.join(RUNE_ROOT, 'compiler', 'bin', 'rune.js');

describe('docs/INSTALL-AGENT.md CLI command verification', () => {
  test('every rune top-level and serve subcommand named in INSTALL-AGENT.md exists in the CLI', () => {
    const doc = readFileSync(path.join(RUNE_ROOT, 'docs', 'INSTALL-AGENT.md'), 'utf-8');
    const mainHelp = execFileSync(process.execPath, [RUNE_BIN, '--help'], { encoding: 'utf-8' });
    const serveHelp = execFileSync(process.execPath, [RUNE_BIN, 'serve', '--help'], { encoding: 'utf-8' });

    // Extract top-level commands listed in main --help
    const topCommands = new Set();
    for (const line of mainHelp.split(/\r?\n/)) {
      const m = line.match(/^\s{4}([a-z][a-z0-9-]*)\s{2,}/);
      if (m) topCommands.add(m[1]);
    }
    assert.ok(topCommands.size >= 10, `expected >=10 CLI commands, found ${topCommands.size}`);

    // Extract serve subcommands listed in serve --help
    const serveSubs = new Set(['setup', 'start', 'stop', 'status', 'doctor', 'connect', 'install', 'key']);
    for (const sub of serveSubs) {
      assert.ok(serveHelp.includes(`serve ${sub}`) || serveHelp.includes(sub), `serve help missing ${sub}`);
    }

    // Parse all `rune <cmd> [sub]` invocations from INSTALL-AGENT.md
    const foundTop = new Set();
    const foundServe = new Set();
    const re = /\brune\s+([a-z][a-z0-9-]*)(?:\s+([a-z][a-z0-9-]*))?/g;
    for (const m of doc.matchAll(re)) {
      const cmd = m[1];
      const sub = m[2];
      // Ignore prose like "rune repository" or "rune package"
      if (['repository', 'package', 'skills', 'free', 'pro', 'business', 'serve'].includes(cmd) && cmd !== 'serve') {
        continue;
      }
      if (topCommands.has(cmd)) {
        foundTop.add(cmd);
        if (cmd === 'serve' && sub && !sub.startsWith('-') && serveSubs.has(sub)) {
          foundServe.add(sub);
        }
      }
    }

    // Specifically verify every code-block / backtick `rune <cmd>` starts with a real command or --version
    const codeCmds = [...doc.matchAll(/`rune\s+([^`]+)`/g)].map((m) => m[1].trim());
    assert.ok(codeCmds.length >= 10, 'expected at least 10 inline rune commands in INSTALL-AGENT.md');
    for (const raw of codeCmds) {
      const [first, second] = raw.split(/\s+/);
      if (first.startsWith('--') || first.startsWith('-')) {
        assert.ok(['--version', '-v', '--help', '-h'].includes(first), `Unknown flag in doc: rune ${raw}`);
        continue;
      }
      assert.ok(
        topCommands.has(first),
        `INSTALL-AGENT.md references unknown CLI command: "rune ${first}" (from "rune ${raw}")`,
      );
      if (first === 'serve' && second && !second.startsWith('-')) {
        assert.ok(
          serveSubs.has(second),
          `INSTALL-AGENT.md references unknown serve subcommand: "rune serve ${second}"`,
        );
      }
    }

    // Ensure key commands are actually covered by the runbook
    for (const req of ['setup', 'init', 'build', 'hooks', 'serve', 'console', 'update', 'doctor']) {
      assert.ok(foundTop.has(req), `INSTALL-AGENT.md should document "rune ${req}"`);
    }
    for (const req of ['setup', 'status', 'doctor', 'connect']) {
      assert.ok(foundServe.has(req), `INSTALL-AGENT.md should document "rune serve ${req}"`);
    }
  });
});
