---
name: "cinematic-scenes"
pack: "@rune/gamedev"
description: "Use when turning a reference image or a look brief into a cinematic real-time three.js scene or trailer: film-lens post chain, golden-hour atmosphere, volumetric clouds and god rays, hero materials, shots cut to music, headless testing, offline 4K render. For frames that read as filmed, not as a game engine. Not for 60 fps gameplay performance."
model: sonnet
tools: [Read, Edit, Write, Grep, Glob, Bash]
---

# cinematic-scenes

Cinematic real-time three.js — a picture (a frame, concept art, a photo, an AI image) or a written look brief becomes a scene that reads as **filmed through a cine lens**: film post chain, derived sun colour, volumetric sky, weathered hero materials, camera language, and optionally a trailer cut to music.

Every number below was tuned on one real production, a 64 s, 12-shot real-time trailer on three.js r187, over many review rounds with a director. Start from these values, not from three.js defaults. Adapted from [threejs-cinematic-skill-for-agents](https://github.com/michaelheina/threejs-cinematic-skill-for-agents) by Michael Heina (MIT) — see [references/NOTICE.md](cinematic-scenes/references/NOTICE.md). The source project's full scene and a live demo: https://www.michaelheina.com/lab/last-autumn-on-earth/.

## When to use

Use for hero shots, landing-page scenes, trailers, key art and look-dev audits where the picture matters more than the frame rate: a laptop or desktop GPU, ~1.45 MP target, one scene.

Do not use it for 60 fps gameplay on mobile hardware. Build the scene with [threejs-patterns](threejs-patterns.md) and [webgl](webgl.md), then borrow single effects from here and scale them down.

## Where this sits in the pack

| Concern | Go to |
|---|---|
| Scene graph, R3F, instancing, LOD, disposal, plain bloom/vignette | [threejs-patterns](threejs-patterns.md) |
| Raw shaders, GLSL chunks, VAOs, textures | [webgl](webgl.md) |
| Dust, sparks, smoke as pooled particles | [particles](particles.md) |
| Camera that follows a gameplay target, shake, zoom (2D) | [camera-system](camera-system.md) |
| AudioContext, buffers, spatial SFX, music crossfade | [audio-system](audio-system.md) |
| Film chain, atmosphere, shot table, music clock, offline render | this skill |
| A landing-page hero, scroll-driven camera or 3D product viewer (lazy load, tiers, reduced motion, LCP/CLS/INP budgets) | `@rune/ui` → `landing-patterns` → `references/cinematic-hero.md`, `scroll-camera.md`, `web3d-performance.md` |
| A trailer or product video: script, shot list, captions, music licence, headless render to MP4 (16:9, 9:16, 1:1), loudness | `@rune/content` → `video-repurpose` → Mode B: `references/trailer-pipeline.md`, `render-and-encode.md`, `ui-recording.md` |

This skill adds what those do not cover: the look. It does not repeat their disposal, pooling or manager code.

## Reference files

Read the one you need, when you need it. They are under `references/`.

| File | Covers |
|---|---|
| [post-chain.md](cinematic-scenes/references/post-chain.md) | MSAA, AO, volumetrics, DOF, depth-aware motion blur, bloom, streaks, god rays, film pass, grade, grain |
| [sky-clouds-atmosphere.md](cinematic-scenes/references/sky-clouds-atmosphere.md) | atmosphere chunk, volumetric clouds, second deck, cirrus, storm, cloud shadows, god-ray checklist |
| [terrain-vegetation.md](cinematic-scenes/references/terrain-vegetation.md) | terrain mesh, baked light, strata, snow, ground scrub, trees, leaves |
| [hero-and-life.md](cinematic-scenes/references/hero-and-life.md) | hero structure, weathering, metal without glare, vehicles, cloth, shadow of a moving hero, dust, birds, vortex |
| [trailer-delivery.md](cinematic-scenes/references/trailer-delivery.md) | shot table, end card, music clock, ambience, loader and controls, publishing, offline 4K render |
| [testing-lookdev.md](cinematic-scenes/references/testing-lookdev.md) | headless render tools, A/B procedure, motion checks, debug params, AI-reference loop |
| [lessons.md](cinematic-scenes/references/lessons.md) | bug catalogue: symptom, cause, fix |

## Workflow

**Step 1 — Read the reference and write the look brief**

Ask only what decides the build: still, camera move or trailer; length; music; aspect; where it is published; target hardware (phone or laptop). Otherwise start, and send a 5–8 line look brief with the first frame. Write down before coding:

- **Aspect**: 21:9 letterboxed inside a 16:9 stage, by layout and not by drawing black bars (the bars carry the UI).
- **Lens**: vertical FOV — wide 35–40°, normal 24–30°, long 12–18°. Long lenses magnify mid-distance terrain facets.
- **Sun**: azimuth and elevation read from shadows and rims. Daylight is ~34° up, behind the camera to one side. Golden hour is stronger: **12–15° up, behind the hero** for most shots, giving rim light, rays fanning behind the hero, backlit dust and glowing leaves.
- **Light colour from sun height**, not hand-tinting: transmittance through a spherical atmosphere (Rayleigh, Mie ×1.8 for dust, ozone). At 13° the sun is about `(1, 0.76, 0.47)`; at 34°, `(1, 0.93, 0.80)`.
- **Atmosphere**: haze blue-grey away from the sun, warm only toward it; cloud types; storm or clear.
- **Grade**: where warmth and saturation sit. Avoid a global sepia: warm highlights, cool shadows.
- **Scale cues** (people ~24 px tall, cables, railings, windows) and a **hero**: the hero gets geometry and shader detail, everything else is silhouette plus atmosphere.

**Step 2 — Scaffold with the full post chain on day one**

The look lives in post and light, not in polygons. Build [the chain](cinematic-scenes/references/post-chain.md) before the scene content.

```
src/   index.html main.js core.js glsl.js post.js sky.js terrain.js flora.js fauna.js
       <hero>.js trailer.js music.js ambience.js world.js render.js
tools/ build.mjs cams.mjs seq.mjs flick.mjs     dist/ index.html + audio
```

- three.js from a CDN import map (r187+); bundle with esbuild (`external: ['three']`); inline into one HTML file.
- `core.js`: fullscreen-pass helper, half-float targets, one **shared uniform object `U`**, and **`patch(mat)`** binding `U` into every material through `onBeforeCompile` with a unique `customProgramCacheKey`.
- **Every material goes through `patch()`.** An unpatched material compiles the stock fog chunk against your replaced one and renders NaN black blocks.
- **Replace three's fog chunks** with your atmosphere (haze, height fog, cloud shadows on every material) and **clamp pixel luminance to ~14 before the MSAA resolve**. Single-pixel glints otherwise become flickering streaks.
- Every animated thing is a **pure function of trailer time `T`**: seekable, loopable, renderable frame by frame.

**Step 3 — Block the world at the hero camera**

Terrain, sky, atmosphere and sun first, then the hero, vegetation and life (birds, dust, leaves). Render a check frame after each layer and look at it. Recipes: [sky](cinematic-scenes/references/sky-clouds-atmosphere.md), [terrain](cinematic-scenes/references/terrain-vegetation.md), [hero, vehicles, life](cinematic-scenes/references/hero-and-life.md).

**Step 4 — Match the reference side by side**

Reference | render. Fix composition, sun side, haze and palette. Optional but very effective: the [AI-reference loop](cinematic-scenes/references/testing-lookdev.md#the-ai-reference-loop) — render 4–5 key frames, send them to an image model as image-to-image "make this a live-action film still, keep the composition", list the differences, implement them.

**Step 5 — Shots, music, sound, UI**

Shot design is below. Music clock, ambience, loader and controls: [trailer-delivery.md](cinematic-scenes/references/trailer-delivery.md). Cut to bars (60 BPM → 4 s), put the most spectacular move on the climax, let the audio clock be the master clock, fade the end card in from black after the last hit.

**Step 6 — Verify in motion, then publish**

Stepped frame sequences at a real `dt`, a false-colour mask for any effect that "does nothing", before/after crops, a phone emulation. Read [lessons.md](cinematic-scenes/references/lessons.md) before shipping — most "looks fake" problems are in it. Optional offline 4K render: [trailer-delivery.md](cinematic-scenes/references/trailer-delivery.md#offline-4k-render).

## Agent rules

1. **Look before you claim.** Render a check frame after every change and read it (headless Chrome with SwiftShader works, see [testing-lookdev.md](cinematic-scenes/references/testing-lookdev.md)). Numbers lie; crops do not.
2. **Never overwrite an approved version.** Snapshot `src` and the build (a commit, tag or `versions/vN/`) before every risky change. Each review round is a new version; the approved one stays the base.
3. **Show before/after**: same camera, same time, labelled crops stacked old over new. A contact sheet at 640 px hides subtle changes; crop.
4. **Artifacts only appear in motion** — motion-blur ghosts, flicker, shimmer. Verify with stepped sequences at a real `dt`, never only with stills.
5. **Check the build you ship is the build you approved.** Build-time substitutions (look variant, version tag) must be verified in `dist/` before a render or publish; a wrong key silently falls back to another look.
6. **Show the final video to the user before publishing it anywhere.**
7. Reply in the user's language; code comments and on-screen UI in English unless asked otherwise.

## Camera language

Every shot: `{ name, dur, fov, dof:[K, focus, maxPx], mb?, punch?, tint?, vol?, shaft?, hand?, cam(u, ctx) }`.

- Constant-speed moves, cut mid-motion. Rack focus linearly **in dioptres**; focus breathing `fov *= 1 − 0.12/focus`.
- Operator's hand: slow unrelated sines plus tremor, ±5 cm, look 0.42 %, roll 0.2°, times a per-shot `hand` (chase 1, finale 0.15).
- Close foliage in front of the lens: **defocus it hard** (`dof [120, 140, 24]`). Sharp near leaves read as polygons.
- Dolly-zoom finale: pull back while the lens tightens; the hero holds size while the world swells.
- Telephoto at hills 1–3 km shows mesh facets. Frame far ranges at 6–10 km through haze, or go wider.
- A shot that follows a moving subject (a flock, a vehicle): put the camera on the line from the landmark through the subject, so the landmark stays behind it whatever the simulation did. Time the subject's path so it crosses the sunlit side then — lit birds against a dark sky read, birds against a grey storm vanish. Predict the subject's position at the shot's world time for the sky window, with a margin; the boot-time pose gives a seam.
- Free-camera shots follow [camera-system](camera-system.md) for smoothing and shake decay; the film-style hand and breathing above replace its random shake.

## Defaults cheat-sheet

| Thing | Value |
|---|---|
| Picture | 21:9 in 16:9 stage, MSAA 4, HDR half-float, ≤1.45 MP, DPR ≤ 2 |
| Sun (golden hour) | 13° up, behind the hero, colour from transmittance |
| DOF | `[30, focus, 11]`, 56 samples, oval 0.6, edge blur 10.5 px; near foliage `[120, f, 24]` |
| Motion blur | reprojection, 16 taps, **depth-aware gather**, 70 px max, shutter from **smoothed dt**, per-shot ×1–4.2 |
| Streaks / ghosts | 0.085 / 0.014, threshold 1.9, clamp 14, temporal 0.14 s |
| Lens | distortion 0.085, CA 0.0034, film grain 0.05 (size 1.35) |
| Grade | Hable ×1.9, warm highlights / cool shadows, lift 0.01, S-curve 0.5, sat 1.1 |
| Haze | away from sun `(0.60,0.67,0.75)`, toward sun warm `sa²`, ×0.92; uniform density 0.36e-4/m |
| Volumetric pass | ½ res, 36 steps, 4.5 km, dust 0.6e-4/m · 350 m, per-shot `vol` (0 in a chase into the sun) |
| God rays | ¼ res, 40 samples, decay 0.955, sky only; per-shot ramp e.g. `shaft:[1.6,2.8]`, `shth:0.8` |
| Clouds | 4 scattering octaves (a×0.52, b×0.38, c×0.55), erosion 0.40, billow tile 10.4 km, alto deck 7.3 km |
| Metal | metalness 0.55, roughness ×0.6, env 1.9, glint soft-knee `s/(1+s/3.2)`, grazing spec ×0.3 |
| Pixel clamp | 14 (in the atmosphere chunk, before MSAA resolve) |
| Crown shadow | `mix(0.24, 1, exp(−2·tl))` |
| Hand-held | ±5 cm, look 0.42 %, roll 0.2° × per-shot hand |

These values are a starting point tuned for one golden-hour, hazy-plain look. Change them with the frame in front of you; do not tune a number you have not rendered.

## Sharp Edges

| Failure Mode | Severity | Mitigation |
|---|---|---|
| Motion blur gathers foreground into the background: ghost copy of every edge, coloured bands in the sky, only visible in motion | HIGH | Depth-aware gather (skip samples nearer than the pixel); shutter from smoothed `dt` |
| A material not routed through `patch()` renders NaN black blocks | HIGH | One `patch()` for every material; unique `customProgramCacheKey` |
| Single-pixel HDR glints become flickering streaks and lens-ghost dots | MEDIUM | Clamp luminance to ~14 before the MSAA resolve; cap glints at the source, not with global bloom |
| Whole image reads as one sepia | MEDIUM | Warm only mids and highlights, cool shadows, blue-grey haze away from the sun |
| God rays vanish after a "better" change | MEDIUM | Keep bright sky next to the sun; per-shot storm, shaft ramp and old cloud layout overrides |
| Judging the look from stills or a 640 px contact sheet | HIGH | Stepped sequences at real `dt`; crop and stack before/after |
| Tuned values copied into a mobile gameplay scene | MEDIUM | Scope check: this is a ≤1.45 MP desktop-GPU look; scale down with [threejs-patterns](threejs-patterns.md) |

## Done When

- Look brief written; reference and render compared side by side
- Full post chain in place, every material routed through `patch()`, luminance clamped
- Every shot checked at start, middle and end, plus the cut frames
- Motion verified with stepped frames at real `dt` (blur halos, flicker, shimmer)
- [lessons.md](cinematic-scenes/references/lessons.md) read against the build
- Approved version preserved; shipped `dist/` confirmed to be the approved build
- Final video shown to the user before any publish

## Cost Profile

~4,000 tokens for this file, plus 1,500–4,000 per reference read. A look-dev audit reads post-chain and lessons only (~6,000 tokens). A full trailer build reads all of them and spends most output on shaders. Sonnet for the build; haiku for grep passes and contact-sheet bookkeeping.

## Attribution

Adapted from [threejs-cinematic-skill-for-agents](https://github.com/michaelheina/threejs-cinematic-skill-for-agents), © 2026 Michael Heina, MIT License. The full licence text is in [references/NOTICE.md](cinematic-scenes/references/NOTICE.md), which ships with the pack. The source's example project, images and audio are not part of Rune; see the live demo above.
