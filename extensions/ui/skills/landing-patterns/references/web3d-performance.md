# Web 3D: performance, fallbacks and accessibility rules

Part of [landing-patterns](../../landing-patterns.md). These rules apply to every three.js hero, scroll-driven scene and product viewer in [cinematic-hero.md](cinematic-hero.md) and [scroll-camera.md](scroll-camera.md). The point of this file: **the 3D layer must add nothing to the cost of the first paint and must never be the only way to use the page.** Core Web Vitals background and fixes: [web-vitals](../../web-vitals.md). Scene memory and disposal: `@rune/gamedev` → `threejs-patterns`.

The numbers are starting budgets. Put the ones you adopt in CI (Lighthouse CI budgets, a bundle-size check) so a regression fails the build.

## Budgets

| Metric | Budget | How to hold it |
|---|---|---|
| Entry JS added by the 3D feature | ≤ 2 KB gzip (the boot shim only) | `import('three')` and the scene are one lazy chunk; no static `three` import anywhere in the entry graph |
| Lazy 3D chunk (three + scene + post) | ≤ ~300 KB gzip | Import from `three` by named exports, check with a bundle analyzer; three.js core alone is roughly 150–200 KB gzip depending on version, so there is little room for extra libraries |
| Hero/product assets over the wire | desktop ≤ 2 MB, mobile ≤ 800 KB, sky/env ≤ ~300 KB | Draco/meshopt geometry, KTX2 textures, JPEG/AVIF HDRI; fewer, smaller textures on tier 1–2 |
| LCP | ≤ 2.5 s at p75, and **no worse with the 3D layer than without** | The poster `<img>` or headline is the LCP element; nothing 3D is requested before `load` |
| CLS | ≤ 0.1; the 3D layer contributes 0 | Reserve the canvas box with `aspect-ratio` / fixed height before it loads; canvas is absolutely positioned inside it; never resize the canvas when the mobile address bar collapses (`svh` units) |
| INP | ≤ 200 ms p75 | No task > 50 ms while the user can interact: `await renderer.compileAsync(scene, camera)`, create textures and geometry in slices across idle callbacks, keep pointer handlers to writing a target value |
| Long tasks during boot | none > 100 ms on a mid-range phone | Profile the boot in the Performance panel with 4× CPU throttling |
| Frame time while live | tier 3 ≤ 12 ms, tier 2 ≤ 16 ms, tier 1 ≤ 33 ms (30 fps cap) | Adaptive tier drop, below |

Measure LCP, CLS and INP with the 3D layer **on and off** on the same build, on a throttled mid-range device profile, and report the delta. Field data: the `web-vitals` library (with attribution) in RUM, split by tier.

## Tiers

Decide once before loading anything heavy, then adapt at runtime.

```ts
type Tier = 0 | 1 | 2 | 3;

export function pickTier(): Tier {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return 0;          // static path
  const conn = (navigator as any).connection;
  if (conn?.saveData || /(^|-)(2g|3g)$/.test(conn?.effectiveType ?? '')) return 0;
  if (!hasWebGL2()) return 0;                                                      // see no-WebGL below
  const mobile = matchMedia('(pointer: coarse)').matches || innerWidth < 768;
  const cores = navigator.hardwareConcurrency ?? 4;
  const mem = (navigator as any).deviceMemory ?? 4;                                // Chromium only
  if (mobile && (cores <= 4 || mem <= 3)) return 1;
  if (mobile) return 2;
  return cores >= 8 && mem >= 8 ? 3 : 2;
}
```

For a real GPU lookup use `detect-gpu` (benchmark-based tier 0–3 and an `isMobile` flag) and map its tier onto the table; the heuristic above is the fallback when its data cannot load.

| Tier | Who | What runs |
|---|---|---|
| 0 | No WebGL, software renderer, reduced motion, save-data, slow network, tier lookup failed | **No three.js request.** Poster image (or looped muted poster video) only |
| 1 | Low-end phones | DPR 1, ≤ 30 fps, tone mapping only, baked sky, no post passes, tiled grain texture, no pointer parallax, scroll-camera shots become crossfaded stills |
| 2 | Mid phones, integrated GPUs | DPR ≤ 1.5, half-res bloom + one composite pass (grade, vignette, grain), FXAA, 60 fps |
| 3 | Discrete / recent GPUs | DPR ≤ 2 within the pixel cap, optional MSAA 4×, full web cut of the look |

**Adaptive drop**: average frame time over 60 frames; if it exceeds the tier's budget by 50 %, drop one tier, **at a calm moment** (a shot change, a scroll stop, or while the canvas is faded out) so the change does not pop. Do not move up automatically without a long hysteresis (several seconds of headroom); never oscillate. Record the final tier in your analytics, and keep a `?tier=` URL parameter for testing.

## DPR and pixel caps

```ts
const MAX_PIXELS = { 1: 0.6e6, 2: 1.0e6, 3: 1.45e6 }[tier];          // 1.45 MP = the cinematic-scenes desktop target
const MAX_DPR   = { 1: 1, 2: 1.5, 3: 2 }[tier];
function resize(w: number, h: number) {                               // CSS px
  const dpr = Math.min(devicePixelRatio, MAX_DPR, Math.sqrt(MAX_PIXELS / (w * h)));
  renderer.setPixelRatio(dpr);
  renderer.setSize(w, h, false);                                      // false: CSS size stays in your stylesheet → no layout shift
}
```

Resize on `ResizeObserver`, debounced, and only change the render resolution at cuts or when the canvas is hidden.

## Pause rules

Nothing renders when nobody can see it.

- **Offscreen**: `IntersectionObserver` (`rootMargin: '100px'`) on the stage; when it leaves, stop the render loop and any audio. In R3F use `frameloop="demand"` and `invalidate()`.
- **Tab hidden**: `document.visibilitychange` → stop the loop; on return, **reset the clock** so the first `dt` is not several seconds (a camera that jumps on return is the usual bug).
- **Idle**: when the camera has settled and no animation is running, stop. Wake on scroll, pointer, resize, or a timer.
- **Context loss**: handle `webglcontextlost` (`preventDefault()`, show the poster) and `webglcontextrestored` (rebuild, fade back in). Mobile browsers do reclaim contexts.
- **Far away**: when the hero has been offscreen for a long while (e.g. 30 s), dispose geometries, textures and render targets and optionally `renderer.forceContextLoss()`; rebuild on return. Use the disposal helpers from `threejs-patterns`.
- **Battery**: if `navigator.getBattery` reports low battery and not charging, start one tier lower (feature-detect; do not require it).

## Reduced motion

- Check `matchMedia('(prefers-reduced-motion: reduce)')` before booting **and** listen for `change`; switching it on mid-session must stop travel and grain immediately.
- The reduced path is a deliberate design: one still frame (the poster, or a single render at the best pose) — no push-in, no scroll-camera travel, no idle drift, static grain, no parallax, no autoplaying video. Scroll-camera sections show their stills.
- Provide a visible **Pause animation** button for any motion that runs longer than 5 s and starts on its own (WCAG 2.2.2, Level A). Remember the choice (`localStorage`) and make it the same switch as the reduced-motion path.
- Do not keep a half-speed version of the move as the "reduced" path.

## No-WebGL and failure fallback

```ts
function hasWebGL2(): boolean {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2', { failIfMajorPerformanceCaveat: true });   // rejects software rendering
    gl?.getExtension('WEBGL_lose_context')?.loseContext();                       // release the probe context
    return !!gl;
  } catch { return false; }
}
```

- The poster is in the server HTML, so no script, blocked script, `<noscript>`, failed chunk download, lost context and a Tier 0 device all show the same finished page.
- Generate the poster from the live scene in headless Chrome (same pose, light and grade; see `cinematic-scenes/references/testing-lookdev.md`), at 3 widths, as AVIF + WebP + JPEG in a `<picture>`, art-directed (a portrait crop for phones). Keep the first 1280 px poster ≤ ~150 KB.
- If the lazy import rejects (offline, ad-blocker, deploy mismatch), catch it, leave the poster, and report the failure to your error tracker. Do not retry in a loop.
- Optional: a muted, looped poster video can stand in for Tier 0/1 on fast connections. It is capped at ~1–2 MB, has `playsinline muted loop`, `preload="none"` + a poster, and is **not** autoplayed under reduced motion. The encode commands are in `@rune/content` → `video-repurpose` → `references/render-and-encode.md`.

## Accessibility

- A decorative hero scene: `<canvas aria-hidden="true">`. A product viewer is content: give the wrapper `role="group"` + `aria-label`, give the poster/model a real `alt` describing the product, and expose controls (rotate left/right, zoom-reset, variant picker, hotspots) as real `<button>`s and a radio group — keyboard-operable, visible `:focus-visible`, ≥ 44 px targets.
- No keyboard trap: the canvas is not focusable unless it handles keys; if it does, `Esc` and Tab leave it.
- Never hijack page scroll: `controls.enableZoom = false` on pages that scroll, `touch-action: pan-y` on the canvas, passive listeners.
- Text over the scene meets 4.5:1 (3:1 large) at every pose, in dark and light themes; use a scrim, not a filter on the text. Also check `forced-colors` (the text must still be on a system background).
- No flashing > 3 times per second (watch lightning, strobe cuts and bloom pulses); grain stays subtle.
- Video in the page has captions or a transcript, and no autoplay audio.
- Run `a11y-audit` on the hero section with the canvas on and off.

## Done when

- [ ] `three` is absent from the entry bundle; the lazy chunk and assets are inside the budgets above
- [ ] Poster is the LCP element, in the server HTML, with `width`/`height` and `fetchpriority="high"`
- [ ] LCP, CLS and INP measured with the 3D layer on and off on a throttled mid-range profile; no regression and CLS contribution 0
- [ ] Tier 0 loads no 3D code; tiers 1–3 behave per the table; the adaptive drop is calm and does not oscillate
- [ ] DPR and pixel cap applied; the render resolution changes only at cuts
- [ ] Loop stops offscreen, on a hidden tab and when idle; the clock resets on return; context loss is handled
- [ ] Reduced motion shows a still frame; a visible Pause control exists; the choice persists
- [ ] No-WebGL, blocked-script and failed-chunk cases show the poster with the page fully usable
- [ ] Canvas decorative or labelled; every control is keyboard-operable; scroll is never hijacked; contrast verified at every pose
- [ ] Budgets for JS KB, LCP, CLS and INP are enforced in CI
