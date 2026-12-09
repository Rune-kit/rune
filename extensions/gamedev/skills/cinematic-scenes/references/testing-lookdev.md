# Testing and look-dev: render, look, compare

Part of [cinematic-scenes](../../cinematic-scenes.md). Adapted from Michael Heina's threejs-cinematic-skill-for-agents (MIT, see [NOTICE.md](NOTICE.md)). Frame-budget and GPU-memory checks for gameplay scenes: [game-loops](../../game-loops.md), [threejs-patterns](../../threejs-patterns.md).

## Headless rendering

Playwright + Chrome with SwiftShader (`--use-angle=swiftshader --enable-unsafe-swiftshader --ignore-gpu-blocklist`), routing the page and the three.js CDN to local files. Software rendering is slow (tens of seconds per 1920×822 frame) but deterministic. The page exposes hooks: `__seek(t)`, `__step(dt)`, `__cam([...])`, `__shotReady`.

Write three small tools next to the build (`tools/`):

- `cams.mjs out list.json W H "query"` — one page load, many stills: `{name, tt}` (trailer time) or `{name, cam:[px,py,pz,lx,ly,lz,fov,focus,blur]}`. An optional `"dt": 0.041667` steps one real frame first so **motion blur shows in the still**. Writes PNGs and a contact sheet. Use a long screenshot timeout; heavy frames take >30 s.
- `seq.mjs` — stepped frame sequences with exact `dt`: motion blur, cuts, flicker.
- `flick.mjs` — a flicker map (second time difference), including row-coherent flicker (a streak blinking).
- Brightness scan: render a shot every 0.2 s at low res and print the mean RGB per frame. A sudden step in the numbers finds lighting jumps that stills hide.

## Procedure

1. After every change, render the affected shots and **look** (read the image, crop the area).
2. **A/B against the previous build**: copy the old `index.html` from `versions/` into `dist/`, render the same list, restore, then stack crops old over new with labels.
3. Everything that moves: render with `dt` (motion blur). Halos, ghost edges and shimmer exist only there.
4. Before publishing: every shot at start, middle and end; the cut frames; the end-card transition; a free-camera look-around (floating objects); and a phone emulation (390×844, touch, no element fullscreen, slow network for the loader).

## When an effect "does nothing"

Paint its mask in false colour (`c = vec3(maskA, maskB, maskC)`) before tuning numbers. Check what a variable really means (a `dist` that was not camera distance). Isotropic footprint AA kills streak patterns at grazing angles: fade on the footprint **across** the pattern only. Bands that look obvious at full strength vanish after haze and the filmic curve.

## URL debug parameters worth keeping

Expose every tuned number as a query parameter, so a reviewer can A/B without a rebuild. The source's set, as naming examples: `sunel=`, `sunaz=`, `vol=`, `shaft=`, `shth=`, `punch=`, `grade=`, `fx=`, `exp=`, `alto=`, `hullmetal=`, `hullrough=`, `hullspec=`, `hullenv=`, `voldbg=1` (false-colour volumetric terms), `step=1` (fixed-step mode), `frames=`. Names are yours; the point is that none of the numbers in [the cheat-sheet](../../cinematic-scenes.md) is only reachable by editing code.

## The AI-reference loop

Image models know what a live-action film still of your scene would look like. Use them as an art director, not as a renderer:

1. Render 4–5 key frames of the current build (wide, chase, hero low angle, hero backlit, finale) at the delivery aspect (21:9).
2. Make them reachable by the model service. Most services import only **public HTTPS URLs**; direct uploads from a sandbox are often blocked by its network. A static folder on your own site works.
3. Run image-to-image with two different models, one prompt per frame:
   *"Turn Image 1 (a real-time 3D render) into a real photograph: an ultra-photorealistic live-action film still … Keep exactly the same composition, camera position, horizon line and placement of every element … Replace the CG look with real materials, real atmosphere and real optics … Shot on ARRI Alexa 65 with anamorphic lenses, Kodak Vision3 500T, fine organic film grain … No text, no people. Aspect ratio 21:9."*
   Describe the frame's content in the prompt; give the aspect as a ratio. Some models refuse some frames: move on.
4. Stack render | model A | model B and **list the differences**, then implement them in the scene. On the source production this produced a whole review round:
   - one sepia over everything → warm light, cool shadows, blue-grey sky, deeper blacks;
   - pale cardboard mountains → rocky ranges with aerial perspective and snow on the peaks;
   - cut-out clouds → lit tops, dark grey-blue bellies, merged masses;
   - a floating vehicle → a crisp cast shadow;
   - clean metal → rust bleeds from rivets and seams;
   - an empty plain → scrub bushes everywhere.
5. Use the same models for **design choices** (several versions of a character or vehicle as stills, the client picks one, you match it in geometry).
