# component-patterns — state matrix snapshots and visual diff

> Reference for `component-patterns.md`. Use it when a component or screen changes, when adding a theme or responsive layout, or when checking that nothing else changed.
>
> Ported for Playwright from [anomalyco/rune](https://github.com/anomalyco/rune) (MIT): its playground stories captured across themes, scales and reduced motion (`crates/rune/README.md` → "Playground"), and its story-by-story comparison in `scripts/kit-diff.py` and `scripts/kit/shots.mjs` (2× renders, animations paused at their end, diff image, `similarity` and `off` scores). Rewritten here; no source code copied.

## State matrix

One screenshot of the default state misses regressions that only appear in dark mode, on a phone, under reduced motion, or in an error state. Capture a matrix instead.

**Axes** (drop axes the product does not have):

| Axis | Values |
|---|---|
| Colour scheme | `light`, `dark` (plus high contrast / `forced-colors` if supported) |
| Viewport | desktop (e.g. 1280×720), mobile (e.g. 390×844) |
| Motion | `no-preference`, `reduce` |
| State | default, hover, focus-visible, open/expanded, disabled, loading, empty, error (plus drop-zone `isDragActive`/`isDragAccept`/`isDragReject` and theme-toggle `light`/`dark` states where present) |
| Scale (optional) | browser zoom or root font size 100%, 125%, 200% |

Not every combination is needed. Cover every axis value at least once, and add full combinations for the components the change touches.

Works with or without Storybook: open a story by id, or open the page/route and drive the state with the scenario steps from the [UI verification loop](../../../../../skills/browser-pilot/references/ui-verification-loop.md).

**Capture rules**
- Pin clock, locale, timezone, DPR and fonts; use fixture data (see [ui-recording.md](../../../../content/skills/video-repurpose/references/ui-recording.md#prepare-a-clean-safe-repeatable-state)).
- Wait for `document.fonts.ready`. Pause animations at their end so overlays are fully shown: `document.getAnimations().forEach(a => { const t = a.effect?.getComputedTiming(); a.currentTime = t && Number.isFinite(t.endTime) ? t.endTime : 0; a.pause(); })`. Under `reduce`, capture the reduced result as it is.
- Name files by id: `<component>__<scheme>__<viewport>__<motion>__<state>.png`, plus the accessibility snapshot `….aria.yml`.
- Keep captures as files. Report a table (cell, result, diff scores, note), not pasted images.

```ts
import { chromium } from '@playwright/test';
const cells = [];
for (const colorScheme of ['light', 'dark'] as const)
  for (const vp of [{ n: 'desktop', width: 1280, height: 720 }, { n: 'mobile', width: 390, height: 844 }])
    for (const reducedMotion of ['no-preference', 'reduce'] as const)
      cells.push({ colorScheme, vp, reducedMotion });

const browser = await chromium.launch();
for (const c of cells) {
  const ctx = await browser.newContext({ colorScheme: c.colorScheme, reducedMotion: c.reducedMotion,
    viewport: { width: c.vp.width, height: c.vp.height }, locale: 'en-US', timezoneId: 'UTC' });
  const page = await ctx.newPage();
  await page.goto('http://localhost:3000/settings');
  await page.evaluate(() => document.fonts.ready);
  await page.getByRole('button', { name: 'Account' }).hover();
  const id = `settings__${c.colorScheme}__${c.vp.n}__${c.reducedMotion}__hover`;
  await page.screenshot({ path: `matrix/${id}.png`, animations: 'disabled', caret: 'hide' });
  await ctx.close();
}
await browser.close();
```

## Visual and structural diff

Compare the "before" captures (baseline from master or the previous run) with the "after" captures of the same cells, in the same pinned conditions.

**Structural diff (accessibility snapshot).** Diff the `aria.yml` files as text (`git diff --no-index before.aria.yml after.aria.yml`). Any change in roles, names, states or order is a behaviour change: intended or a regression, decide per line.

**Visual diff (image).** Compare pixels and report two numbers, as kit-diff does:
- `similarity` = 100 × (1 − mean |before − after| / 255) over RGB; 100 means identical.
- `off` = % of pixels whose largest channel difference is more than 24/255 (a visible change).

Playwright's own `expect(page).toHaveScreenshot()` gives a pixel diff with a configurable threshold and writes a diff image; use it when the project already has Playwright tests.

```js
// node diff.mjs before.png after.png  — needs: npm i pngjs
import fs from 'node:fs';
import { PNG } from 'pngjs';
const a = PNG.sync.read(fs.readFileSync(process.argv[2]));
const b = PNG.sync.read(fs.readFileSync(process.argv[3]));
if (a.width !== b.width || a.height !== b.height) { console.log(JSON.stringify({ sizeChanged: [a.width, a.height, b.width, b.height] })); process.exit(0); }
let sum = 0, off = 0; const n = a.width * a.height;
for (let i = 0; i < a.data.length; i += 4) {
  let m = 0;
  for (let k = 0; k < 3; k++) { const d = Math.abs(a.data[i + k] - b.data[i + k]); sum += d; m = Math.max(m, d); }
  if (m > 24) off++;
}
console.log(JSON.stringify({ similarity: +(100 * (1 - sum / (n * 3 * 255))).toFixed(2), off: +(100 * off / n).toFixed(2) }));
```

**Reading the result**
- Size changed → layout changed; check the tree and boxes before looking at pixels.
- `off` near 0 and tree unchanged → no visible change.
- Pixels changed, tree unchanged → styling change; confirm it was intended.
- Tree changed → behaviour or content change; confirm it was intended.

Thresholds are guidance: anti-aliasing and font rendering differ between machines, so compare captures made in the same environment (same OS, browser version, DPR). Review diffs; do not auto-accept changed baselines. Update a baseline only after a person or the task owner confirms the change is intended.

## Overlay & Interactive Primitive States (`radix-ui/primitives`, MIT)

For popovers, dialogs, dropdown menus, tooltips, tabs, and accordions, verify the interaction & a11y contract established by [radix-ui/primitives](https://github.com/radix-ui/primitives) (MIT) across your state matrix:

- **State & placement attributes**: capture and animate via `data-state="open"` / `data-state="closed"` (and `data-side="top"|"right"|"bottom"|"left"`, `data-align`), anchoring transitions to `--radix-*-content-transform-origin`. See `animation-patterns/references/premium-motion-patterns.md` §2 & §4 for concrete CSS and Motion recipes.
- **Focus & dismiss contract**: verify keyboard Tab focus trap while open, `Escape` key dismiss, outside-pointer dismiss, and **focus restoration** back to the triggering control on close.
- **ARIA parity**: assert `aria-expanded`, `aria-controls`, `role="dialog"|"menu"|"listbox"`, and accessible name in every `open` cell's `.aria.yml` snapshot.

## Done when

- [ ] Matrix covers every axis value at least once, and full combinations for changed components
- [ ] Conditions pinned; animations paused at end; files named by cell id
- [ ] Before/after compared with tree diff and the two image scores
- [ ] Every difference marked intended or regression; baselines updated only after confirmation
- [ ] Results reported as a table with file paths
