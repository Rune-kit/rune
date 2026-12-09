# The film/lens post chain

Part of [cinematic-scenes](../../cinematic-scenes.md). Adapted from Michael Heina's threejs-cinematic-skill-for-agents (MIT, see [NOTICE.md](NOTICE.md)).

All passes run in HDR half-float. Order matters. For a plain bloom/vignette setup on a gameplay scene, use [threejs-patterns](../../threejs-patterns.md) instead.

## Pass order

1. **Scene pass, MSAA ×4** (`samples: 4` render target). Draw the **sky inside this pass** (a backdrop mesh), never alpha-composite it afterwards: with alpha-to-coverage foliage a late composite turns leaves pale pink.
2. **SAO** at half res. The noise pattern is **fixed per pixel**, not rotating per frame, or it shimmers in the shadows.
3. **Volumetric shadowed in-scattering** (half res) — see below.
4. **Exposure adaptation**: slow (≈2 s, the eye settling as cloud shadows cross), target clamp 0.84–1.22. Reset at every cut.
5. **CoC + DOF** with **oval (anamorphic) bokeh** and **edge softness**:
   ```glsl
   float edgeCoc(vec2 uv){ vec2 p = uv*2.0-1.0; return uEdge*smoothstep(0.28, 1.22, p.x*p.x + p.y*p.y*0.26); } // uEdge ≈ 10.5 px
   float coc(float z, vec2 uv){ return min(uDof.x*abs(1.0/z - 1.0/uDof.y) + edgeCoc(uv), uDof.z); }            // K, focus m, max px
   // 56 golden-angle samples, radius += stepK/radius, offset vec2(cos(a)*0.60, sin(a)) -> oval bokeh;
   // background samples cannot blur over a sharper foreground: if (zs > z0) cs = min(cs, c0*2.0);
   ```
   Per shot `dof = [K, focus, maxPx]`: typical `[30, focus, 11]`; wide establishing `[30, 620–950, 6]`; macro-ish `[48, 21, 18]`; a walk through trees with leaves near the lens `[120, 140, 24]`.
6. **Camera motion blur by reprojection**, 180° shutter at 24 fps:
   ```glsl
   vec4 prev = uReproj * vec4(vUv*2.0-1.0, depth*2.0-1.0, 1.0);
   vec2 vel = (vUv - (prev.xy/prev.w*0.5+0.5)) * uShutter;
   vel *= min(1.0, 70.0/length(vel*uRes));                       // max 70 px
   // depth-aware gather: a sample NEARER than this pixel is skipped, so the sky round an object is smeared only with sky
   float zc = linZ(depth);
   for (int i = 0; i < 16; i++) {
     vec2 uv2 = vUv + vel*((float(i) + 0.5 + jitter)/16.0 - 0.5);
     float w = step(zc*0.93, linZ(texture(tDepth, uv2).r));
     acc += texture(tColor, uv2).rgb*w; ws += w;
   }
   o = ws > 0.5 ? acc/ws : centre;
   ```
   - Without the depth test the background picks up the foreground along its own velocity: a **ghost copy of every edge**, coloured bands running into the sky, and a halo. Invisible in stills, obvious in motion.
   - `uShutter = min(8, (1/48) / dtSmoothed * mbScale)` with `dtSmoothed += (dt − dtSmoothed)·0.06`. The raw frame time makes the blur length jump with every browser hitch: a crawling, flickering halo.
   - A hero moving **with** the camera (a vehicle in a chase): reconstruct world position with `uInvVP`, skip pixels within its radius **and above its underside** (`w3.y > obj.y − 0.75`), or the road under it stays sharp.
   - Per-shot `mb`: chase 4.2, fast orbit 1.5, default 1.
7. **Bloom** on a mip chain (Karis-weighted first downsample).
8. **Anamorphic streaks + ghosts — subtle.** Strength `0.085`, ghosts `0.014`. Source = the pre-filtered half-res bloom level, thresholded (`uTh = (1.9, 14)`), softened vertically and **smoothed in time (≈0.14 s)** so a source flickering behind leaves or birds dims instead of blinking a line across the frame. Horizontal pyramid of 5 levels. Many tiny bright glints (metal, wet) scatter **lens-ghost dots** across the frame: fix the glints, not the ghosts.
9. **Light shafts (god rays)**: quarter res, 40 samples marched toward the sun's screen position, **sky pixels only** (`depth == 1`), fixed per-pixel jitter, decay 0.955; skip the pass unless the sun is in or near frame. Warm tint `(1.0, 0.88, 0.70)`, strength ≈3. Make strength and threshold **per shot** and ramp them for a musical rise: `shaft: [start, end]`, `shth`. Rays need **bright sky gaps next to the sun**: dimming the horizon haze or darkening the clouds near the sun kills them ([sky reference](sky-clouds-atmosphere.md)).
10. **Film pass**, in this order: barrel distortion (`k ≈ 0.085`, anamorphic squeeze `p.y*p.y*0.26` in r²) → chromatic aberration `0.0034`·r² → edge softness/diffusion → **halation** `(1, 0.33, 0.12)·max(bloom−1, 0)·0.085` → streaks and ghosts → veiling glare from a sun just outside frame → shafts → exposure → highlight desaturation → **Hable filmic** (`hable(col*1.9)/hable(11.2)`) → grade (below) → per-shot `tint` → optional per-shot `punch` (S-curve 0.45, shadows −18 %, +12 % saturation, for hazy plains) → vignette (~0.18, mostly softness) → sRGB → **film grain**.
11. **Letterbox by layout**, not by drawing black: a 21:9 `#frame` inside a 16:9 `#stage`.

## Grade

A global warm print `*(1.06,1,0.875)` turns everything one sepia — sky, sand, shadows. Real film keeps blue sky and cool shadows and puts the warmth in the light:

```glsl
col *= mix(vec3(0.98,1.0,1.03), vec3(1.045,1.0,0.91), smoothstep(0.12,0.70,l));
col  = mix(col, col*vec3(0.90,0.985,1.10), (1.0-smoothstep(0.0,0.38,l))*0.65);
col  = col*(1.0-0.012) + vec3(0.009,0.010,0.012);
col  = pow(max(col,0.0), vec3(0.97));
col  = mix(col, col*col*(3.0-2.0*col), 0.50);
col  = max(mix(vec3(dot(col, vec3(0.2126,0.7152,0.0722))), col, 1.10), 0.0);
```

Per-shot `tint`: open plain slightly cooler `(0.96, 0.99, 1.05)`, finale warmer `(1.04, 1, 0.93)`.

## Film grain

Film model: grains are a share of the **frame**, not of the pixel; densest in the mids, thinner in shadows and highlights; a fresh pattern each 1/24 s.

```glsl
vec2 gp = gl_FragCoord.xy*(1080.0/uRes.y)/size + vec2(h(f24,2.3), h(f24,7.9))*977.0;
float a = gn(gp) + gn(gp*1.93+17.0)*0.62 + gn(gp*3.71+51.0)*0.38;   // 3 octaves of rounded grains
float g = (a - 1.0)*1.35, l = clamp(luma, 0.0, 1.0);
float resp = mix(0.35, 1.0, 4.0*l*(1.0-l));
col += (vec3(g) + chroma*colourAmt) * amount * resp;                 // amount 0.05, size 1.35, colour 0.2
```

Per-pixel speckle reads as digital noise, not film.

## Volumetric shadowed in-scattering (half res)

The atmosphere chunk assumes all air is sunlit. A separate pass gives light beams and dark lanes:

- March each view ray through the same height fog: 36 steps packed near the camera (`t = L·u²`), max 4.5 km.
- Per-step visibility: cloud shadow (×0.9), broken up by weather-texture noise at the 700–1500 m scale of cloud gaps so the light separates into beams; then the sun shadow map (`sampler2DShadow`, 4 rotated taps, **cubed**: for the air a leaf counts darker than for the thing it lights).
- Extra thin dust only this pass sees: 0.6e-4 /m, 350 m height scale. Keep it separate from the far haze density — you will want to thin the far haze without losing the beams.
- Depth-aware 7-tap blur in x and y; depth-aware bilinear upsample; composite `c = c·T + haze·0.62·deficit + haze·vec3(1.05,0.98,0.90)·inscatter`, weighted by a forward-scatter phase (g 0.55).
- Per shot `vol`: 0 for a chase straight into the sun, 1.3–1.6 for a god-ray climax. Keep a debug flag that shows the terms in false colour.

## Heat haze and horizon shimmer (in the composite pass)

- Exhaust: closest approach of the view ray (clamped to the surface depth) to each hot-air segment behind a nozzle `[nozzle, nozzle + axis·2.8·flameLength]`, radius 0.22 → 0.97 m; offset the lookup by an animated noise gradient, 7–9 px × (frame height/820).
- Shimmer ≈0.9 px on distant ground where rays graze the plain (depth 0.9–4.5 km, |dir.y| < 0.045).

## At every cut

Reset motion-blur history (no reprojection across a cut), exposure adaptation and streak accumulation. Resolution changes from an auto-scaler also wait for a cut.

**Gate weave and exposure flicker** at strong values read as a broken renderer. If used: weave ≤0.9 px at 24 fps cadence, flicker ±0.6 %, judged only in motion.
