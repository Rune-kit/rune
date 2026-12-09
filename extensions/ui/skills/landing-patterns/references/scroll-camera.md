# Scroll-driven camera: one scene, one shot per section

Part of [landing-patterns](../../landing-patterns.md); see also [animation-patterns](../../animation-patterns.md) for the DOM-layer scroll animations. A single three.js scene is kept alive behind the page and the camera moves between **shots** as the reader scrolls — the shot table from `@rune/gamedev` → `cinematic-scenes` (`references/trailer-delivery.md`), with scroll position as the clock instead of music. Load, tiers, pause and reduced-motion rules are in [web3d-performance.md](web3d-performance.md); they apply here unchanged.

## Principles

1. **Native scroll only.** No wheel hijacking, no `overflow: hidden` with a faked scroll position, no snap-jacking. Keyboard, touch inertia, find-in-page, anchors and screen-reader navigation must keep working. A smooth-scroll library is optional; if you add one, test Tab, Space/PageDown, `#anchors` and browser back/forward.
2. **One shot per section.** Section `i` owns shot `i`: `{ pos, target, fov, grade, hold }`. The copy for the section is HTML in the normal flow; the scene is a `position: sticky` (or `fixed`) background.
3. **The camera follows a damped target, it is not glued to `scrollY`.** Scroll maps to a *desired* pose; the camera eases toward it with `1 - exp(-dt * k)`. Raw `scrollY → camera` makes every scroll tick and every trackpad jitter visible.
4. **Hold, then move.** Shot `i` is centred on section `i`: the camera holds for the middle ~60 % of the section and travels across the boundary to the next shot. Constant-speed travel across the whole page looks like a screensaver.
5. **Render on demand.** Draw only while the camera is still settling or something in the scene animates; stop the loop when idle ([web3d-performance.md](web3d-performance.md#pause-rules)).
6. **The page without the scene is complete.** Each shot has a poster still; with WebGL off, reduced motion on, or tier 0, the sections show their poster stills in the normal flow.

## Layout

```html
<main class="story">
  <div class="stage" aria-hidden="true"><canvas></canvas></div>   <!-- sticky, decorative -->
  <section data-shot="0"><h1>…</h1></section>
  <section data-shot="1"><h2>…</h2></section>
  <section data-shot="2"><h2>…</h2></section>
</main>
```

```css
.story { position: relative; }
.stage { position: sticky; top: 0; height: 100svh; margin-bottom: -100svh; z-index: 0; pointer-events: none; }
.stage canvas { width: 100%; height: 100%; display: block; touch-action: pan-y; }
.story > section { position: relative; z-index: 1; min-height: 100svh; }   /* copy over the scene */
```

`100svh` (small viewport height) keeps the stage from resizing when the mobile address bar collapses — a resize would rebuild render targets mid-scroll.

## Shot table and camera

```ts
type Shot = { pos: [number, number, number]; target: [number, number, number]; fov: number; exposure: number; warmth: number };

const shots: Shot[] = [
  { pos: [0, 1.2, 9],  target: [0, 1, 0],   fov: 32, exposure: 1.0, warmth: 0.8 },   // establishing
  { pos: [3, 1.6, 5],  target: [0, 1.2, 0], fov: 30, exposure: 1.0, warmth: 0.9 },   // reveal
  { pos: [-1, 1.0, 2.6], target: [0, 1, 0], fov: 26, exposure: 1.1, warmth: 1.0 },   // detail
];

// Where we are in the story: 0 … shots.length - 1, from the sections' real offsets (viewport middle as the playhead)
function storyProgress(sections: HTMLElement[]): number {
  const mid = innerHeight * 0.5;
  let i = 0;
  for (let n = 0; n < sections.length; n++) if (sections[n].getBoundingClientRect().top <= mid) i = n;
  const r = sections[i].getBoundingClientRect();
  return i + Math.min(1, Math.max(0, (mid - r.top) / r.height));
}

const ease = (t: number) => t * t * (3 - 2 * t);          // smoothstep
function holdThenMove(p: number): number {                // p from storyProgress → eased shot coordinate
  const q = Math.min(shots.length - 1, Math.max(0, p - 0.5));   // shot i sits at the centre of section i
  const i = Math.min(shots.length - 2, Math.floor(q)), f = q - i;
  const g = f < 0.3 ? 0 : f > 0.7 ? 1 : (f - 0.3) / 0.4;        // hold near each centre, move across the boundary
  return i + ease(g);
}
```

The camera is still for the middle ~60 % of each section so the copy sits against a steady frame; adjust 0.3 / 0.7 to the copy length (with a single shot, skip the function). `poseAt(p)` is your own helper: it blends `shots[floor(p)]` and `shots[ceil(p)]` by the fractional part. Interpolate positions with a `CatmullRomCurve3` through the shot positions when the path must curve, and interpolate `fov`, `exposure` and `warmth` linearly on the same coordinate.

```ts
// each frame, only while active
const desired = poseAt(holdThenMove(storyProgress(sections)));          // pos, target, fov, grade
const k = 1 - Math.exp(-dt * (reduced ? 1000 : 5));                       // damping; instant if reduced motion
camera.position.lerp(desired.pos, k);
look.lerp(desired.target, k);                                              // lerp a look-at target, then camera.lookAt(look)
camera.fov += (desired.fov - camera.fov) * k; camera.updateProjectionMatrix();
const moving = camera.position.distanceTo(desired.pos) > 1e-3 || Math.abs(camera.fov - desired.fov) > 1e-2;
if (!moving && !sceneIsAnimating) stopLoop();                              // wake on scroll / resize
addEventListener('scroll', wake, { passive: true });                       // passive: never block the scroll thread
```

Rules for the move:

- **Cuts vs. moves.** Between distant poses (a different side of the product) prefer a short crossfade or a dip through the grade instead of a long fly-through; flying through geometry shows seams you did not model.
- **Grade per shot** (exposure, warmth, grain amount) changes with the shot coordinate — it is the cheapest way to make the sections feel like different scenes.
- **Do not re-layout during scroll.** No DOM measuring inside the scroll handler beyond one `getBoundingClientRect` per section per frame; cache section tops and recompute on `resize` and `ResizeObserver`.
- **Jump links and reload.** Opening `#shot-2` or restoring scroll after reload must place the camera on shot 2 immediately (snap, no fly-in).
- **DOM-layer motion** (text reveals, progress bars) can use CSS scroll-driven animations (`animation-timeline: scroll()` / `view()`) where supported — feature-detect with `CSS.supports('animation-timeline: scroll()')` and fall back to an `IntersectionObserver` class toggle. Keep the WebGL camera on the JS path above.
- If you use GSAP ScrollTrigger, use `scrub: 0.5` (a lag, which is the damping) and register the scene inside `gsap.matchMedia()` so the reduced-motion branch builds no timeline.

## Reduced motion and fallbacks

- `prefers-reduced-motion: reduce` → no camera travel. Show shot `i` as a still (a poster or a single rendered frame) and switch between stills with no animation or a ≤ 200 ms opacity change. Do not leave a half-speed version of the same move.
- Tier 0 / no WebGL → the section's poster image in the flow (`<picture>` with AVIF/WebP/JPEG), same copy, same layout.
- The stage is `aria-hidden`; everything that carries meaning is in the section's HTML.

## Done when

- [ ] Native scroll untouched: wheel, touch, keyboard, `#anchor`, back/forward and find-in-page all work
- [ ] One shot per section with a poster still for each; page complete without the scene
- [ ] Camera damped toward a target pose; hold-then-move; no per-tick jitter
- [ ] Loop stops when settled and offscreen; scroll listener is passive
- [ ] `#shot` links and scroll restoration snap to the right shot
- [ ] Reduced motion shows stills, with no travel
- [ ] Checked at 375 / 768 / 1280 px, with the address bar collapsing, and no CLS from the stage
- [ ] [web3d-performance.md](web3d-performance.md#done-when) passes
