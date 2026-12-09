# Terrain and vegetation

Part of [cinematic-scenes](../../cinematic-scenes.md). Adapted from Michael Heina's threejs-cinematic-skill-for-agents (MIT, see [NOTICE.md](NOTICE.md)). For instancing and LOD of repeated geometry, see [threejs-patterns](../../threejs-patterns.md).

## Terrain

Analytic height function → mesh. Use a **log-polar fan mesh centred on the hero** (fine near, coarse to ~27 km), a full circle so a free camera can turn round.

- Terrain must be **concave toward the eye**, or the mid-ground hides behind the nearest ridge.
- **Bake** sun self-shadowing (march over the heightfield) and sky occlusion into vertices on the CPU when the sun is fixed; the real shadow map covers only the near few hundred metres. For far ridges, soften the baked shadow (`mix(v, 0.35+0.65v, far)`) so the coarse mesh does not step.
- Mountain relief finer than the mesh: domain-warped ridged noise in the normal, each octave faded by its pixel footprint before it ripples ("crinkled foil").
- **Peak height has a ceiling set by the mesh.** Making the far range taller and sharper (×1.3) revealed the radial rings of the mesh as terraces. Keep to about `pow(ridged, 1.8)·1150 m`, or densify the mesh.
- **Never use a sawtooth (`fract`) in heights or in a normal perturbation.** Ledges built from `smoothstep(.., fract(z/28))` have a hard step every 28 m; its derivative draws rows of bright and dark dashes across far peaks like brickwork. Use a sine profile and fade it early by the vertical footprint:
  ```glsl
  float led = 0.5 + 0.5*sin(6.2832*(z/28.0 + 0.25*noise(P.xz*0.003)));
  hm += 1.2*led*steep*(1.0 - smoothstep(1.5, 4.0, fwidth(P.y)));
  ```
- **Rock faces**: bedded strata in three tones with pale benches, using a dipping bed coordinate `z = y + 16·sin(x·0.0019) + 10·sin(z·0.0016) + 6·noise`. Include a ~120 m formation band (`noise(z·0.0085)`) or nothing reads from 10 km. Keep the fine bands weak (amplitudes 0.07/0.04): strong bands look like contour lines once the grade adds contrast. Add desert-varnish streaks on steep faces and pale talus at the slope foot.
- **Snow on far peaks** (only when the reference suggests it): ragged snow line ±110 m of noise around ~1080 m, held on gentler faces and ridge crests, streaking down gullies, only beyond 2.5–4.5 km, grey-white `(0.70,0.72,0.76)`. Paper white reads as cotton.
- A long lens (14–18°) at hills 1–3 km away magnifies mesh facets: frame far ranges at 6–10 km through haze, or go wider.
- A scene built for one view is empty from above. Keep cranes under 25–30 m unless vegetation covers the valley.
- Find the tallest peaks numerically (scan `heightAt` on a grid) and aim shots at them.

## Ground near the camera

- Sand/soil/straw palette by noise, a road or path with ruts and a grassy crown, dirt-texture detail near.
- Wind-blown sand ribbons painted on the ground hardly read; real wind needs particles ([particles](../../particles.md)).
- **Scrub**: hundreds of dry twig bushes (≈60 thin cylinders in a dome each, instanced, per-instance brown → grey-olive colour, casting shadows) dotted over the plain around the action, not just along the road.
- Pebbles: thousands of jittered squashed icosahedra along the vehicle path.

## Vegetation

Use a procedural tree generator (the source used the MIT-licensed ez-tree) with photo textures, and a custom material with **alpha-to-coverage plus a mip coverage boost**:

```glsl
float mip = max(0.0, 0.5*log2(max(dot(dx,dx), dot(dy,dy))));   // dx/dy = dFdx/dFdy of uv*texSize
tx.a *= 1.0 + mip*0.28;                                          // thin edges stop blinking at distance
```

- Fluffy crown normals mixed with card normals, leaf translucency, darker crown interior.
- **Crown self-shadowing** (the biggest realism win): per leaf vertex store the position relative to the crown centre / crown half-size (`aCP`) and the size (`aExt`). In the vertex shader rotate the sun into tree space (`transpose(mat3(instanceMatrix))`), intersect the ray toward the sun with the unit ellipsoid to get the path length `tl`; `vCrown = mix(0.24, 1, exp(-2·tl))` multiplies direct light, translucency ×`mix(0.45,1,·)`, indirect ×`mix(0.62,1,·)`.
- **No two leaves alike**: per-leaf hash → redder, yellower, still-green or dry-brown shift, brightness ×0.82–1.18, browned edges. Smaller, more leaves (×1.5 count, ×0.75 size). Changing the leaf count changes the random sequence of the tree generator, so trees can come out bare; adjust thresholds instead.
- Edge-on sun flash on leaves; clumped crowns (`keep = smoothstep(.30,.45,clump)*smoothstep(.12,.40,|clumpPos|)`).
- Wind as gust fronts travelling across the scene (~15 m/s); fine jitter fades with distance.
- Ground the plants with painted "shade from above" maps (near 440 m, far 3.4 km), including sun-elongated ellipses for plants outside the shadow map.
- Far bushes beyond ~450 m are dots. Use recognisable trees with trunks, in groups.
- **Close foliage in front of the lens**: low-poly branches read as polygons. Defocus hard (`dof [120, focus, 24]`) before adding geometry.
- Check from a free camera for floating crowns and trees intersecting props; place a ring of trees around the hero last (seeded RNG).
