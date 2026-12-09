# Cinematic 3D hero and product showcase

Part of [landing-patterns](../../landing-patterns.md). The picture quality (film post chain, derived sun colour, golden-hour atmosphere, shot language) lives in `@rune/gamedev` → `cinematic-scenes`; read its `references/post-chain.md` and `references/sky-clouds-atmosphere.md` for the values. This file only adds what a **web page** needs on top: how the hero loads, what is cut from the chain, and how a product is shown. Every performance rule is in [web3d-performance.md](web3d-performance.md); every number below is a starting point to tune, not a result measured on a production page.

## When a 3D hero is the right call

- The page sells a look: product, game, brand film, developer tool with a strong visual. Skip it for dense documentation or a form-first page.
- The headline, subhead and CTA stay **HTML**. The scene is a background layer or a side panel — never the only place the offer is written.
- The page must be complete with the scene turned off (no WebGL, reduced motion, save-data, a failed download). Design that version first and add the scene on top.
- Anti-AI Design Contract still applies: no gradient-blob sky, no default indigo grade, and keep the split or asymmetric layout — put the subject off-centre and the copy in the open half of the frame.

## Load order (the part that protects LCP)

1. **Server HTML**: hero copy, CTA, and a poster `<img>` (`width`/`height`, `fetchpriority="high"`, not lazy). The poster is the LCP element, so it is the same frame the camera starts on.
2. **After `load`** and when the hero is near the viewport: pick a tier ([web3d-performance.md](web3d-performance.md#tiers)). Tier 0 stops here.
3. `import('three')` plus the scene chunk — dynamic import, never in the entry bundle, never `<link rel="preload">`. Use `requestIdleCallback` (with a `setTimeout` fallback) so it cannot compete with first paint.
4. Build the scene, `await renderer.compileAsync(scene, camera)`, render **3 frames**, then crossfade poster → canvas over ~400 ms. The poster stays in the DOM until then, so there is no blank frame.
5. Start the camera move only after the crossfade ends.

```ts
// hero-boot.ts — the only code that ships in the entry bundle (~1 KB)
const hero = document.querySelector<HTMLElement>('[data-hero-3d]')!;

async function boot() {
  const tier = pickTier();                       // see web3d-performance.md
  if (tier === 0) return;                        // poster stays — fully valid page
  const { mountHero } = await import('./hero-scene');   // three + scene in one lazy chunk
  const handle = await mountHero(hero, { tier });
  hero.dataset.state = 'live';                  // CSS fades the poster out
  return handle;
}

// requestIdleCallback is missing in some browsers (Safari has long lacked it) — feature-detect, never call it bare.
const idle = (fn: () => void) =>
  'requestIdleCallback' in window ? window.requestIdleCallback(fn, { timeout: 2000 }) : setTimeout(fn, 200);

if (document.readyState === 'complete') idle(() => void boot());
else addEventListener('load', () => idle(() => void boot()), { once: true });
```

```css
[data-hero-3d] { position: relative; aspect-ratio: 16 / 9; min-height: 60svh; } /* reserved box → no CLS */
[data-hero-3d] canvas, [data-hero-3d] .poster { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
[data-hero-3d] canvas { opacity: 0; transition: opacity .4s; }
[data-hero-3d][data-state='live'] canvas { opacity: 1; }
[data-hero-3d][data-state='live'] .poster { opacity: 0; transition: opacity .4s .1s; }
```

## The slow push-in

The signature move. Start values (tune by eye, check in stepped frames at a real `dt` — see `cinematic-scenes/references/testing-lookdev.md`):

| Parameter | Start value | Why |
|---|---|---|
| Lens | fov 28–38° (long lens) | Flattering perspective; wide fov makes the push-in read as a game camera |
| Travel | 6–12 % of the camera-to-subject distance | A visible but calm move; more reads as a zoom effect |
| Duration | 8–14 s, `easeInOutSine` | Slow enough to read as film, short enough to finish while the user is still on the hero |
| After the move | hold, then ≤ 0.3° idle drift (slow sine) | A frozen frame looks like a failed load; big drift looks like a bug |
| Parallax | camera yaw ±2° from pointer, damped (`1 - exp(-dt * 4)`) — **off** on touch and under reduced motion | Depth without a gimmick |
| Loop | never snap back; either hold or reverse with the same ease | A visible reset is the most noticeable defect |

Drive the move from one function of time `T` (not from accumulated `dt`), so the poster, the stepped test frames and the live camera all agree. This is the same rule as the trailer clock in `cinematic-scenes`.

## Web cut of the film look

The full chain (MSAA, AO, volumetrics, DOF, depth-aware motion blur, streaks, god rays) targets a ~1.45 MP desktop GPU. On a landing page keep the parts that read on screen and are cheap:

| Keep (tier 2–3) | Cost | Notes |
|---|---|---|
| ACES or AgX tone mapping | free | `renderer.toneMapping`; set exposure per shot |
| One composite pass: grade + vignette + grain | 1 full-screen pass | Use the grade and grain functions from `post-chain.md`, merged into a single shader |
| Half-resolution bloom (threshold high, strength low) | 1–2 small passes | Highlights only; no blanket glow |
| Baked sky: pre-rendered HDRI / sky texture ≤ ~300 KB | one texture | Derive the sun colour with `sky-clouds-atmosphere.md`, bake it in a headless render, ship the JPEG/KTX2 |
| Contact/baked shadow under the subject | one texture | Not a shadow-map at 8192 |

| Drop on the web | Why |
|---|---|
| Volumetric clouds, god-ray ray-march, volumetric in-scattering | Per-pixel cost far above a landing-page budget; fake with a baked sky and a soft additive sprite |
| Depth-aware motion blur, DOF | Only worth it in offline renders; the slow push-in barely needs them |
| MSAA 8×, AO | Use FXAA/SMAA or MSAA 4× on tier 3 only |

**Golden hour** on the web is a lighting recipe, not a simulation: low sun (about 8–15° above the horizon), warm key against a cool fill, long soft shadows, a faint warm halation on bright edges, and a grade that lifts shadows toward teal and highlights toward amber. Keep the page's brand palette (`palette-picker`) in the grade so the scene matches the UI, instead of pasting an orange filter over a blue brand.

**Grain** is texture, not motion: step it at 24 fps (not every frame), keep amplitude low, and on tier 1 swap procedural noise for a tiled grain texture. Under reduced motion the grain is static.

**Text over the scene**: put a scrim or a gradient mask behind the copy and test contrast (≥ 4.5:1 body, ≥ 3:1 large) on the first, middle and last camera pose — the sun and grade change between them.

## 3D product showcase

Pick the lightest tool that does the job:

| Need | Use |
|---|---|
| Rotate, zoom, AR, one product, minimal code | `<model-viewer>` (Google web component): `loading="lazy" reveal="interaction" poster="…" camera-controls ar shadow-intensity="1"`, plus an `alt` that describes the product |
| Branded, cinematic, variants, custom lighting | three.js / React Three Fiber with the same lazy boot as the hero |
| The product is a UI, not an object | Skip 3D. Use a real UI capture — see `@rune/content` → `video-repurpose` → `references/ui-recording.md` |

Showcase rules:

- **Asset**: GLB with Draco or meshopt geometry and KTX2 (Basis) textures; start from ≤ 100k triangles on desktop and ≤ 30k on mobile, one material per visual part, no 4K textures on a 400 px viewport. Target ≤ 2 MB over the wire on desktop and ≤ 800 KB on mobile (budgets in [web3d-performance.md](web3d-performance.md#budgets)). Loading, compression and disposal: `@rune/gamedev` → `asset-pipeline`, `threejs-patterns`.
- **Light**: a small environment map (256–1024 px) for reflections plus one key light; a soft contact shadow; neutral backdrop or the page background so the product sits in the layout instead of in a box.
- **Controls**: drag-to-orbit limited to a sensible polar range, damping on, **zoom off** (wheel zoom hijacks page scroll), `touch-action: pan-y` on the canvas so a vertical swipe still scrolls the page.
- **Variants**: swap material colour/texture on the same mesh, never reload the model; preload the next variant's texture on idle. Variant choice is a radio group (real `<input type="radio">` or `role="radiogroup"`) that also drives the checkout line item.
- **Hotspots**: HTML buttons positioned from projected anchors, reachable by Tab, each with an accessible name; the callout text is real DOM text.
- **Idle**: a slow turntable (≈ 20–30 s per revolution) that stops on interaction, on hover-out after a pause, and under reduced motion.
- **Poster**: render the poster from the same scene and light in headless Chrome (`cinematic-scenes/references/testing-lookdev.md`), so the first paint and the live scene match.

## Done when

- [ ] Copy, CTA and price are HTML; the page is complete with the canvas removed
- [ ] Poster is the LCP element and matches the camera's first pose
- [ ] three.js and the scene are a lazy chunk, loaded after `load` and idle, absent from the entry bundle
- [ ] The scene fades in only after 3 rendered frames; no blank frame, no layout shift
- [ ] Push-in is one function of time; no snap on loop; ≤ 0.3° idle drift
- [ ] Look is the web cut (tone map + one composite pass + half-res bloom); expensive passes dropped on tier 1–2
- [ ] Text contrast verified at the first, middle and last pose
- [ ] Product viewer: compressed GLB within budget, zoom off, `touch-action: pan-y`, variants and hotspots keyboard-operable
- [ ] Every item in the [web3d-performance.md](web3d-performance.md#done-when) checklist passes
