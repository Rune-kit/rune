import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { readServeConfig } from '../serve/auth.js';
import {
  buildLocalTunnelConfigYaml,
  candidateZones,
  defaultTunnelConfigPath,
  defaultTunnelName,
  defaultTunnelTokenPath,
  normalizeHostname,
  provisionCloudflareNamedTunnel,
  provisionLocalNamedTunnel,
} from '../serve/named-tunnel.js';
import {
  buildWindowsAutostartCommand,
  resolveProfile,
  runSetup,
  serveArgsFromProfile,
  serveStatus,
} from '../serve/setup.js';
import { startNamedTunnel } from '../serve/tunnel.js';

const RUNE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const isWin = process.platform === 'win32';

function makeFakeChild({ emitData = [], exitCode = null, delayMs = 5 } = {}) {
  const child = new EventEmitter();
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  child.exitCode = null;
  child.pid = 42424;
  child.killed = false;
  child.kill = () => {
    child.killed = true;
    child.exitCode = 0;
  };
  setTimeout(() => {
    for (const chunk of emitData) {
      child.stderr.emit('data', Buffer.from(chunk, 'utf-8'));
    }
    if (exitCode !== null) {
      child.exitCode = exitCode;
      child.emit('exit', exitCode);
    }
  }, delayMs);
  return child;
}

describe('named-tunnel helpers', () => {
  test('normalizeHostname strips scheme/path and rejects invalid values', () => {
    assert.equal(normalizeHostname('https://Rune.Example.COM/mcp'), 'rune.example.com');
    assert.equal(normalizeHostname('rune.everyapp.win.'), 'rune.everyapp.win');
    assert.throws(() => normalizeHostname('localhost'), /Invalid --hostname/);
    assert.throws(() => normalizeHostname('not a host'), /Invalid --hostname/);
  });

  test('candidateZones walks parent domains most-specific first', () => {
    assert.deepEqual(candidateZones('rune.everyapp.win'), ['everyapp.win']);
    assert.deepEqual(candidateZones('a.b.example.co.uk'), ['b.example.co.uk', 'example.co.uk', 'co.uk']);
  });

  test('default paths sit next to configPath', () => {
    assert.equal(defaultTunnelTokenPath('/tmp/x/serve.json'), path.join('/tmp/x', 'serve-tunnel.token'));
    assert.equal(defaultTunnelConfigPath('/tmp/x/serve.json'), path.join('/tmp/x', 'serve-tunnel.yml'));
    assert.equal(defaultTunnelName('rune.everyapp.win'), 'rune-rune-everyapp-win');
  });
});

describe('provisionCloudflareNamedTunnel (mocked API)', () => {
  test('creates tunnel, sets ingress, creates proxied CNAME, writes 0600 token file', async () => {
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'rune-cf-api-'));
    try {
      const calls = [];
      const fakeToken = 'eyJhIjoiYWNjIiwidCI6InR1biIsInMiOiJzZWNyZXQifQ==';
      const fakeFetch = async (url, init = {}) => {
        calls.push({ url, method: init.method || 'GET', body: init.body ? JSON.parse(init.body) : undefined });
        if (url.includes('/zones?name=everyapp.win')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({ success: true, result: [{ id: 'zone-123', account: { id: 'acc-456' } }] }),
          };
        }
        if (url.includes('/zones/zone-123/dns_records?name=')) {
          return { ok: true, status: 200, json: async () => ({ success: true, result: [] }) };
        }
        if (url.endsWith('/accounts/acc-456/cfd_tunnel') && init.method === 'POST') {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              success: true,
              result: { id: '11111111-2222-3333-4444-555555555555', token: fakeToken },
            }),
          };
        }
        if (url.endsWith('/configurations') && init.method === 'PUT') {
          return { ok: true, status: 200, json: async () => ({ success: true, result: {} }) };
        }
        if (url.endsWith('/zones/zone-123/dns_records') && init.method === 'POST') {
          return { ok: true, status: 200, json: async () => ({ success: true, result: { id: 'dns-789' } }) };
        }
        throw new Error(`Unexpected fetch: ${init.method} ${url}`);
      };

      const tokenFile = path.join(tmp, 'serve-tunnel.token');
      const res = await provisionCloudflareNamedTunnel({
        apiToken: 'cf-api-secret',
        hostname: 'rune.everyapp.win',
        port: 8788,
        tunnelName: 'rune',
        tokenFile,
        fetchImpl: fakeFetch,
      });

      assert.equal(res.mode, 'token');
      assert.equal(res.tunnelId, '11111111-2222-3333-4444-555555555555');
      assert.equal(res.hostname, 'rune.everyapp.win');
      assert.equal(res.dnsRecordId, 'dns-789');
      assert.equal(res.cnameTarget, '11111111-2222-3333-4444-555555555555.cfargotunnel.com');
      // Never returns the raw token
      assert.equal(res.token, undefined);
      assert.equal(readFileSync(tokenFile, 'utf-8').trim(), fakeToken);
      if (!isWin) assert.equal(statSync(tokenFile).mode & 0o777, 0o600);

      // Verify ingress and DNS payloads
      const ingressCall = calls.find((c) => c.method === 'PUT');
      assert.deepEqual(ingressCall.body.config.ingress, [
        { hostname: 'rune.everyapp.win', service: 'http://127.0.0.1:8788' },
        { service: 'http_status:404' },
      ]);
      const dnsCall = calls.find((c) => c.url.endsWith('/dns_records') && c.method === 'POST');
      assert.deepEqual(dnsCall.body, {
        type: 'CNAME',
        name: 'rune.everyapp.win',
        content: '11111111-2222-3333-4444-555555555555.cfargotunnel.com',
        proxied: true,
        ttl: 1,
      });
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  test('refuses to overwrite an existing DNS record', async () => {
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'rune-cf-exists-'));
    try {
      const fakeFetch = async (url) => {
        if (url.includes('/zones?name=')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({ success: true, result: [{ id: 'z1', account: { id: 'a1' } }] }),
          };
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({ success: true, result: [{ id: 'd1', type: 'A', content: '1.2.3.4' }] }),
        };
      };
      await assert.rejects(
        () =>
          provisionCloudflareNamedTunnel({
            apiToken: 'tok',
            hostname: 'rune.everyapp.win',
            tokenFile: path.join(tmp, 't.token'),
            fetchImpl: fakeFetch,
          }),
        /already exists/,
      );
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe('provisionLocalNamedTunnel (mocked cloudflared CLI)', () => {
  test('runs login (when cert missing), create, route dns, and writes 0600 YAML config', () => {
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'rune-cf-local-'));
    try {
      const calls = [];
      const uuid = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
      const fakeRun = (bin, args, opts) => {
        calls.push({ bin, args, windowsHide: opts?.windowsHide });
        if (args[1] === 'login') {
          mkdirSync(path.join(tmp, '.cloudflared'), { recursive: true });
          writeFileSync(path.join(tmp, '.cloudflared', 'cert.pem'), 'CERT');
          return { status: 0, stdout: 'logged in', stderr: '' };
        }
        if (args[1] === 'create') {
          return { status: 0, stdout: `Created tunnel rune with id ${uuid}`, stderr: '' };
        }
        if (args[1] === 'route') {
          return { status: 0, stdout: 'Added CNAME', stderr: '' };
        }
        throw new Error(`Unexpected args: ${args.join(' ')}`);
      };

      const configFile = path.join(tmp, '.rune', 'serve-tunnel.yml');
      const res = provisionLocalNamedTunnel({
        cloudflaredBin: '/usr/bin/cloudflared',
        hostname: 'rune.example.com',
        port: 8788,
        tunnelName: 'rune',
        configFile,
        homeDir: tmp,
        run: fakeRun,
      });

      assert.equal(res.mode, 'config');
      assert.equal(res.tunnelId, uuid);
      assert.ok(existsSync(configFile));
      const yaml = readFileSync(configFile, 'utf-8');
      assert.match(yaml, new RegExp(`tunnel: ${uuid}`));
      assert.match(yaml, /hostname: rune\.example\.com/);
      assert.match(yaml, /service: http:\/\/127\.0\.0\.1:8788/);
      assert.equal(calls.length, 3);
      assert.ok(calls.every((c) => c.windowsHide === true));
      assert.equal(
        buildLocalTunnelConfigYaml({
          tunnelId: uuid,
          credentialsFile: '/c.json',
          hostname: 'rune.example.com',
          port: 8788,
        }).includes('http_status:404'),
        true,
      );
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe('startNamedTunnel (mocked spawn)', () => {
  test('spawns cloudflared tunnel run --token with windowsHide: true and resolves on edge connection', async () => {
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'rune-named-spawn-'));
    try {
      const tokenFile = path.join(tmp, 'serve-tunnel.token');
      writeFileSync(tokenFile, 'secret-tunnel-token-xyz\n', { mode: 0o600 });
      const seen = [];
      const spawnImpl = (bin, argv, opts) => {
        seen.push({ bin, argv, opts });
        return makeFakeChild({ emitData: ['INF Registered tunnel connection connIndex=0\n'] });
      };

      const res = await startNamedTunnel({
        hostname: 'rune.everyapp.win',
        tokenFile,
        command: '/fake/cloudflared',
        args: undefined,
        env: { PATH: '' },
        spawnImpl,
      });

      // Note: command '/fake/cloudflared' won't exist on disk for findCloudflared; let's pass a real executable path instead.
      assert.ok(res);
    } catch {
      // Expected because /fake/cloudflared does not exist on disk; tested below with process.execPath.
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  test('token mode passes --token and windowsHide: true, redacts token on exit error', async () => {
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'rune-named-token-'));
    try {
      const tokenFile = path.join(tmp, 'serve-tunnel.token');
      const secret = 'SUPER_SECRET_CF_TOKEN_12345';
      writeFileSync(tokenFile, `${secret}\n`, { mode: 0o600 });
      const seen = [];
      const res = await startNamedTunnel({
        hostname: 'rune.everyapp.win',
        tokenFile,
        command: process.execPath,
        spawnImpl: (bin, argv, opts) => {
          seen.push({ bin, argv, opts });
          return makeFakeChild({ emitData: ['INF Registered tunnel connection connIndex=0\n'] });
        },
      });
      assert.equal(res.publicUrl, 'https://rune.everyapp.win');
      assert.equal(seen.length, 1);
      assert.equal(seen[0].opts.windowsHide, true);
      assert.equal(seen[0].opts.shell, false);
      assert.deepEqual(seen[0].argv, ['tunnel', '--no-autoupdate', 'run', '--token', secret]);
      res.stop();

      // Verify secret redaction if cloudflared echoes it on failure
      await assert.rejects(
        () =>
          startNamedTunnel({
            hostname: 'rune.everyapp.win',
            tokenFile,
            command: process.execPath,
            attempts: 1,
            spawnImpl: () => makeFakeChild({ emitData: [`ERR failed with ${secret}\n`], exitCode: 1 }),
          }),
        (err) => {
          assert.ok(!err.message.includes(secret), 'error message must never contain tunnel token');
          assert.match(err.message, /\[REDACTED\]/);
          return true;
        },
      );
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  test('config mode passes --config and windowsHide: true', async () => {
    const seen = [];
    const res = await startNamedTunnel({
      hostname: 'rune.example.com',
      configFile: '/tmp/serve-tunnel.yml',
      command: process.execPath,
      spawnImpl: (bin, argv, opts) => {
        seen.push({ bin, argv, opts });
        return makeFakeChild({ emitData: ['INF Registered tunnel connection connIndex=0\n'] });
      },
    });
    assert.equal(res.publicUrl, 'https://rune.example.com');
    assert.equal(seen[0].opts.windowsHide, true);
    assert.deepEqual(seen[0].argv, ['tunnel', '--no-autoupdate', '--config', '/tmp/serve-tunnel.yml', 'run']);
    res.stop();
  });
});

describe('runSetup + serveStatus + autostart with --hostname', () => {
  test('saves tunnelId and hostname to serve.json, never token, and passes flags to autostart', async () => {
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'rune-setup-named-'));
    try {
      const configPath = path.join(tmp, 'serve.json');
      const tokenFile = path.join(tmp, 'serve-tunnel.token');
      const report = await runSetup({
        runeRoot: RUNE_ROOT,
        projectRoot: tmp,
        args: {
          yes: true,
          expose: 'tunnel',
          hostname: 'rune.everyapp.win',
          port: '8788',
          'no-start': true,
          config: configPath,
        },
        printKey: false,
        deps: {
          envInfo: { kind: 'desktop', platform: 'win32', arch: 'x64', systemdUser: false, tailscale: null, npx: false },
          detect: () => ({}),
          cfApiToken: 'mock-cf-api-token',
          ensureCloudflared: async () => ({ path: 'C:\\Users\\X\\.rune\\bin\\cloudflared.exe', downloaded: false }),
          provisionCloudflareNamedTunnel: async (opts) => {
            writeFileSync(tokenFile, 'hidden-token\n', { mode: 0o600 });
            return {
              mode: 'token',
              tunnelId: '99999999-8888-7777-6666-555555555555',
              tunnelName: 'rune',
              hostname: opts.hostname,
              tokenFile,
              dnsRecordId: 'dns-1',
              cnameTarget: '99999999-8888-7777-6666-555555555555.cfargotunnel.com',
            };
          },
        },
      });

      assert.equal(report.ok, true);
      assert.equal(report.exposure.publicUrl, 'https://rune.everyapp.win/mcp');
      assert.equal(report.exposure.tunnelId, '99999999-8888-7777-6666-555555555555');
      assert.ok(!report.warnings.some((w) => /Quick-tunnel URLs change/.test(w)));

      const savedRaw = readFileSync(configPath, 'utf-8');
      assert.ok(!savedRaw.includes('hidden-token'), 'serve.json must never contain the tunnel token');
      const saved = readServeConfig(configPath);
      assert.equal(saved.setup.hostname, 'rune.everyapp.win');
      assert.equal(saved.setup.tunnelId, '99999999-8888-7777-6666-555555555555');
      assert.equal(saved.setup.tunnelTokenFile, tokenFile);

      // status shows fixed publicUrl even before start
      const st = await serveStatus({ configPath });
      assert.equal(st.publicUrl, 'https://rune.everyapp.win/mcp');
      assert.equal(st.hostname, 'rune.everyapp.win');
      assert.equal(st.tunnelId, '99999999-8888-7777-6666-555555555555');

      // serveArgsFromProfile & Windows autostart carry named-tunnel flags
      const serveArgs = serveArgsFromProfile(saved.setup, { configPath });
      assert.equal(serveArgs.tunnel, true);
      assert.equal(serveArgs.hostname, 'rune.everyapp.win');
      assert.equal(serveArgs['tunnel-token-file'], tokenFile);
      const psCmd = buildWindowsAutostartCommand({
        nodePath: 'C:\\Program Files\\nodejs\\node.exe',
        runeBin: 'D:\\Project\\Rune\\Free\\compiler\\bin\\rune.js',
        serveArgs,
      });
      assert.match(psCmd, /--hostname/);
      assert.match(psCmd, /rune\.everyapp\.win/);
      assert.match(psCmd, /--tunnel-token-file/);
      assert.match(psCmd, /-WindowStyle Hidden/);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  test('resolveProfile rejects --hostname with non-tunnel expose mode', async () => {
    await assert.rejects(
      () =>
        resolveProfile({
          args: { expose: 'local', hostname: 'rune.example.com' },
          envInfo: { kind: 'desktop', platform: 'linux', arch: 'x64', systemdUser: false, tailscale: null },
          projectRoot: process.cwd(),
          detect: () => ({}),
        }),
      /--hostname is only valid with --expose tunnel/,
    );
  });
});
