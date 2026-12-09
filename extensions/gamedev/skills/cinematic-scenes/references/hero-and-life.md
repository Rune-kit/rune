# Hero materials, vehicles and life

Part of [cinematic-scenes](../../cinematic-scenes.md). Adapted from Michael Heina's threejs-cinematic-skill-for-agents (MIT, see [NOTICE.md](NOTICE.md)). Generic PBR setup and disposal: [threejs-patterns](../../threejs-patterns.md). Pooled spawners: [particles](../../particles.md).

## Building the hero

Procedural lathe profiles plus extrusions; panels, seams, windows and rosettes by shader in object space; analytic crevice darkening; dirt under every ledge; small scale cues (cables, railings, pipes, tiny people).

- Avoid long straight vertical strips on a tapering surface and deep narrow ribs: they catch the sun as white lines.
- Give the hero a tiny bit of exposure to the sky (rim) and keep the strongest contrast on it.

## Weathering (soot-and-rain wash)

- **Drips** from the top seam of every panel: thin columns, random length 0.5–3 m, darkening ×0.5.
- **Rust runs** below panel seams: `smoothstep(0.58,0.78, noise(flow.x*1.1, row))·smoothstep(len*1.8, 0, below)` → `alb*(0.66,0.38,0.21)` at 0.85.
- **Rust bleeds** from seams and rivet lines, a hand-span apart, fading down the panel, faded by footprint: `smoothstep(.62,.80, noise(flow.x*7.5, row*2.3))·smoothstep(len*0.9, 0, below)` → `alb*(0.80,0.50,0.30)` at 0.7.
- Splashed dirt on the lowest 3 m, blown sand settled on up-facing surfaces (`normal.y` mask), rust patches as matte non-metallic regions (`hRough` high).
- Scale: columns ~0.6 m wide, faded by footprint; thinner ones vanish beyond 50 m.

## Metal that reads as metal — without glare

The naive version (metalness 0.6, roughness 0.36) looks dull grey in most frames and, when the sun lines up, the curved edges blow out into white stripes. Bloom, anamorphic streaks and a **scatter of lens-ghost dots** follow, and the sub-pixel bright rim **shimmers in motion**. What works:

```glsl
// after lights_fragment_end, in the hull material only:
float hs = max(reflectedLight.directSpecular.r, max(reflectedLight.directSpecular.g, reflectedLight.directSpecular.b));
reflectedLight.directSpecular *= 1.0/(1.0 + hs/3.2);           // soft-knee the sun glint (cap ≈ 3.2 above diffuse)
float nv = smoothstep(0.04, 0.30, abs(dot(geometryNormal, geometryViewDir)));
reflectedLight.directSpecular   *= mix(0.30, 1.0, nv);          // no white rim on the silhouette
reflectedLight.indirectSpecular *= mix(0.45, 1.0, nv);          // no bright sky mirror on the silhouette
```

- Metalness 0.55, roughness ×0.6 of the base, `envMapIntensity` 1.9 (the sky reflection is what makes the sheen visible in ordinary frames), metalness masked off where rust or grime raise roughness.
- Tune the cap by eye on the frames where the sun grazes the hull: 1–2 is matte paint, 3–7 is a visible satin sheen, ≥14 is glare and streaks. Clients tend to ask for "visible but not blinding": start at 3.2.
- Fix glare at the source. Do not fix it by lowering bloom or streak strength globally.

## Glowing elements

Windows and rosettes: emissive with a small flicker; keep their streaks (that is where anamorphic flares belong). Copper or gold domes: satin metal (roughness 0.58, metalness 0.9); they flare into a white disc when they catch the sun.

## Procedural vehicles and characters

Tapered limbs (lathe capsules oriented a→b), shell caps for armour, rounded boxes, Catmull-Rom tubes for hoses and straps. Procedural DataTextures (fabric weave + creases + dust in folds; painted shell scuffs; hull panels, rivets, scratches, belly dust, tail soot) as map + roughnessMap + normalMap. Avoid high-frequency weave in normals (stripes).

- A procedural humanoid stays toy-like up close. Say so, and offer a generated 3D model for the body.
- **Generate the design first** with an image model (a few options of the rider or vehicle as live-action stills), let the client pick one, then match it: proportions, helmet, armour, cape colour, engine count. Remove anything that pokes through cloth rather than fixing it.
- Cloth (cape): a plane strip pinned at the collar, travelling waves growing toward the hem, cross folds, sag, cross-wind drift of the free end, torn hem via alphaMap + alphaTest. Recompute normals every frame.

### Path

Deterministic in `T`. Vertical motion from a **Gaussian-smoothed height sampled on a fixed 5 m grid + Catmull-Rom** (raw `heightAt` makes the vehicle jitter); gentle roll from path curvature only.

### Shadow of a moving hero

The scene shadow map covers a few hundred metres around the main structure; a vehicle kilometres away gets only a blob.

- While **the camera is with the vehicle** (camera within ~90 m of it and the vehicle far from the main structure), move the sun shadow camera to the vehicle with a tight ±22 m frustum and update the map every frame: crisp shadows of the vehicle, rider and scrub.
- **Only then.** Following it during other shots (vehicle far away, camera at the main structure) leaves the structure without shadows and returns them with a visible **jump in the lighting** when the vehicle's run ends.
- With a low sun ahead of the camera the shadow falls behind the vehicle, toward the lens and mostly out of frame. If the shadow must read, change the sun or the camera for that shot, and say which.

### Thruster flames — raymarched afterburner

One capped cylinder per nozzle (R 0.30, L 2.45), ray transformed into the mesh's local space, 36 steps; iris, blue-violet shear layer, white Mach diamonds, orange tips, throat spill; `uK ≈ 2`. Too bright turns magenta under bloom. The technique comes from gokayfem/glsl-studies (MIT); credit it in code if you lift theirs.

## Life

### Dust

Instanced billboards with spawn position, time, velocity and life in attributes; ages computed in the vertex shader from `T` (seekable). A trail (big, long-lived) + spray (small, short) + a ground-effect ring (~1000, radial 9–18 m/s, end size 1–2.5 m). Thin only the dust **between the lens and the rider** so the rider stays visible. A CPU pool with a ring buffer is the [particles](../../particles.md) route; this one trades pooling for seekability.

### Birds

Boids (separation, alignment, cohesion) led by moving targets. Use a real bird mesh (~330 triangles: lofted body with head and beak, notched tail, cambered wings, 5 separate primaries per side, averaged normals); soft wing hinge in the vertex shader with a rotated normal; backlit golden feather term. Low-poly birds read as polygons at 11° lenses.

### Falling leaves

Instanced quads whose whole flight is a pure function of time: drop, tumble, drift downwind + spiral, rest, fade. 16–30 cm and ~2600 near the hero; real 10 cm leaves are invisible at 30 m.

### Dust devil (vortex)

Raymarched in metres (height 150 m, width 30 m, base radius 2.4 m, widening as `pow(h,1.5)`, slight lean), 80 steps with hash jitter, 3 shadow steps, HG g 0.25, ground albedo. **Rotation by flow-map two-phase advection** (period 6 s, wall speed 14 m/s, dust rising 6 m/s): rotating the noise by `omega·t` winds it into horizontal stripes within seconds. Debris: ~900 points spiralling up. Keep it slender and far from the action.
