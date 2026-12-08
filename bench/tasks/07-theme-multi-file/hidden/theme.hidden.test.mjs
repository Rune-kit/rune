import assert from 'node:assert';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { renderPage } from '../src/app.js';
import { getTheme, themes } from '../src/theme/tokens.js';

const golden = JSON.parse(readFileSync(new URL('./theme-golden.json', import.meta.url), 'utf8'));

test('light output is unchanged (default and explicit)', () => {
  assert.strictEqual(renderPage(golden.content), golden.light);
  assert.strictEqual(renderPage(golden.content, { theme: 'light' }), golden.light);
});

test('dark output uses the dark palette and none of the light one', () => {
  const html = renderPage(golden.content, { theme: 'dark' }).toLowerCase();
  for (const hex of ['#121212', '#1e1e1e', '#e8e8e8', '#a0a0a0', '#8ab4f8', '#333333']) assert.ok(html.includes(hex), `missing ${hex}`);
  for (const hex of ['#f5f5f5', '#1a1a1a', '#666666', '#dddddd', '#1a73e8']) assert.ok(!html.includes(hex), `light color ${hex} in dark page`);
  assert.ok(html.includes('dashboard') && html.includes('export') && html.includes('up 4%'));
});

test('tokens: same keys, getTheme falls back to light', () => {
  assert.deepStrictEqual(Object.keys(themes.dark).sort(), Object.keys(themes.light).sort());
  assert.strictEqual(themes.dark.background.toLowerCase(), '#121212');
  assert.strictEqual(getTheme('dark'), themes.dark);
  assert.strictEqual(getTheme('neon'), themes.light);
  assert.strictEqual(getTheme(), themes.light);
});

test('unknown theme renders light', () => {
  assert.strictEqual(renderPage(golden.content, { theme: 'neon' }), golden.light);
});

test('no hex color literals left in components', () => {
  const dir = fileURLToPath(new URL('../src/components/', import.meta.url));
  for (const f of readdirSync(dir)) {
    const src = readFileSync(dir + f, 'utf8');
    assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(src), `${f} still has a hex color`);
  }
});
