# design-decision — reference teardown workflow

> Reference for `design-decision.md`, `animation-patterns.md`, and `skills/design/SKILL.md`.
> Use this workflow when the user provides a reference URL, live template demo, or walkthrough video and asks to match its visual craft, transitions, or tactile feel.

## Choosing vs. Crafting

- **UI/UX Pro Max** (`references/ui-pro-max-data/`) is for **choosing**: domain-matched palettes, font pairings, style presets, and baseline UX rules. It prevents bad picks, but a lookup table alone still produces flat, static UI.
- **Reference Teardown + Premium Motion Patterns** (`animation-patterns/references/premium-motion-patterns.md`) + `skills/design/MOTION-CRAFT.md` are for **crafting**: extracting concrete surface ramps, hairline rings, radii, interaction states, transition timings, easing curves, transform origins, and choreography — then reproducing them cleanly in the target project.

## Clean-Room & Ethics Rule

Observe **patterns, tokens, timings, choreography, and UX structure**.
**Never** copy proprietary source code, stylesheets, SVG illustrations, icons, fonts, or paid template assets. Write original recipes in the project's stack (CSS, Motion/Framer, GSAP + Flip, Svelte 5) that reproduce the measured feel.

---

## Workflow (6 Steps)

### Step 1 — Pin the capture environment

Before inspecting a live URL, lock the test harness so measurements are repeatable:
- **Viewports**: desktop `1440×900` (DPR 1) and mobile `390×844` (DPR 2, `hasTouch: true`).
- **Color schemes**: capture both `light` and `dark` (if supported).
- **Motion modes**: capture `reducedMotion: 'no-preference'` first, then `reducedMotion: 'reduce'` (plus any app-level "Calm / Reduce motion" toggle).
- **Strip store chrome**: ignore third-party demo banners or floating "Buy template" pills; record only the product UI.

If the reference is a **video** instead of a live URL:
- Extract frames at 15–30 fps around each interaction (`ffmpeg -i ref.mp4 -vf fps=20 frames/f-%04d.png`).
- Count frames from trigger to settle to derive duration (`frames / fps * 1000` ms) and estimate easing from frame-to-frame displacement deltas (fast initial jump + long tail = `expo.out` / `power3.out`; slight past-target return = `back.out` / underdamped spring).

### Step 2 — Capture every interaction state

Walk the reference systematically and capture screenshots + DOM/animation state for every surface:

| Category | States to capture |
|---|---|
| **Entry** | First load choreography at `0, 150, 350, 600, 1000, 1600 ms` |
| **Navigation** | Page-to-page transition (out + in), active rail/tab indicator glide, settings section switches |
| **Overlays** | Popover / notification menu open & close, account menu, modal open (note anchor origin) & close, side drawer / mobile bottom sheet, `⌘K` command palette |
| **Layout morphs** | List ↔ grid toggle, card expand/collapse, kanban drag/move, filter/sort reorder (FLIP) |
| **Micro-interactions** | Hover lift / magnetic CTA, active press scale, segmented control switch, swipe-to-archive + Undo toast, notification badge/bell feedback |
| **System states** | Theme switch (e.g. circular View Transition reveal), empty state, loading skeleton, error banner, focus-visible ring, `prefers-reduced-motion: reduce` |

### Step 3 — Measure every transition

For each transition, record **all six fields** (never write "smooth fade" or "fast slide"):

1. **Duration** (ms) — separate enter vs. exit (exits are typically 55–70% of enter duration).
2. **Easing curve** — exact `cubic-bezier(x1, y1, x2, y2)`, spring `{ stiffness, damping, mass }`, or GSAP ease (`expo.out`, `power3.out`, `power2.in`, `back.out(1.4)`).
3. **Stagger** — per-item delay (ms), direction/reading order (`row * a + col * b`), and total cap.
4. **Transform origin** — e.g. `50% 0%`, trigger anchor center, or `left center`.
5. **Animated properties** — `opacity`, `transform` (`translateX/Y`, `scale`, `rotate`), `clip-path`, `filter: blur`, or layout geometry via FLIP / `layoutId`.
6. **Reduced-motion fallback** — crossfade duration or instant snap.

Use the bundled Playwright probe `teardown-probe.mjs` (in this directory) to capture computed tokens, live `document.getAnimations()` / Web Animations API timings, CSS transition declarations, and timestamped mid-flight screenshots automatically:

```bash
# Capture tokens, active animations, and mid-flight frames for a live reference URL
node extensions/ui/skills/design-decision/references/teardown-probe.mjs \
  --url "https://example.com/settings/appearance" \
  --click "[role='tab']:nth-of-type(2)" \
  --out ".rune/teardown/settings-tab" \
  --frames "0,60,120,200,320,500,750"
```

The probe writes:
- `tokens.json` — root CSS custom properties, computed surface/ink/border/radius/shadow/font stacks on `body`, cards, buttons, and inputs.
- `animations.json` — captured `Element.prototype.animate` calls, `document.getAnimations()` timings (`duration`, `delay`, `easing`, `keyframes`, `target`), and non-default `transition` declarations.
- `frames/t-0000ms.png …` — timestamped mid-flight screenshots for visual comparison and QA.

### Step 4 — Extract structural & visual tokens

Measure why the reference feels intentional instead of generic:
- **Surface ramp**: ground vs. app frame vs. card vs. recessed well (note low-chroma single-hue tinting in `oklch()` rather than pure white/black).
- **Separation technique**: hairline inset ring (`~6–8%` ink alpha) + diffuse shadow vs. hard borders.
- **Radius hierarchy**: outer frame > cards > controls > pills (keep nested radii concentric: `R_outer = R_inner + padding`).
- **Type & density**: base size, max heading size, letter-spacing on headings, card padding, gutter width, list dividers.
- **Signature motifs**: e.g. framed shell floating on ground, gliding `clip-path` indicator, circular theme reveal, or tactile swipe + Undo.

### Step 5 — Write the reproducible spec (`.rune/reference-spec.md`)

Save the distilled spec to `.rune/reference-spec.md` so `cook`, `animation-patterns`, and `browser-pilot` share one source of truth:

```markdown
# Reference Spec: [Product / Surface]

Source: [URL or video] | Stack target: [React+Motion | Svelte 5+GSAP | CSS]
Captured: [YYYY-MM-DD] | Viewport: 1440×900, 390×844

## 1. Visual Tokens (Original Values Adapted to Brand)
| Role | Light | Dark | Notes |
|---|---|---|---|
| --ground | ... | ... | Outer canvas behind app frame |
| --bg | ... | ... | Main shell surface |
| --card | ... | ... | Elevated card / popover |
| --edge | ... | ... | Hairline ring (6-8% ink alpha) |
| --radius-card / --radius-ctrl | 20px / 10px | — | Concentric nesting |

## 2. Motion & Transition Matrix
| Interaction | Trigger | Properties | Duration (In / Out) | Easing (In / Out) | Stagger | Origin | Reduced-Motion |
|---|---|---|---|---|---|---|---|
| Settings section switch | Tab click | opacity, translateX(±20px) | 420ms / 180ms | cubic-bezier(0.22,1,0.36,1) / power2.in | 40ms rows | center | 180ms fade |
| Notification popover | Bell click | opacity, scale(0.94→1), y(-6→0) | 260ms / 160ms | cubic-bezier(0.23,1,0.32,1) / power2.in | 35ms items | top right (trigger) | 150ms fade |
| Panel list↔grid morph | View toggle | FLIP (x, y, scale) | 500ms | expo.inOut | 30ms | top left | instant swap |

## 3. Acceptance Gates (for Motion-Aware QA)
- Every interaction in Section 2 captured before, mid-flight, and after.
- Measured duration within ±20% of spec; easing family matches.
- Compositor-only properties (`transform`, `opacity`, `clip-path`); zero unallowed `jump` / `sibling-jump` / `reduced-motion-leak`.
- Motion QA score ≥ 8/10 with no dimension at 0 (see `animation-patterns/references/motion-audit.md`).
```

### Step 6 — Build, then verify against the spec

1. Implement transitions using the recipes in [premium-motion-patterns.md](../../animation-patterns/references/premium-motion-patterns.md) and the rules in `skills/design/MOTION-CRAFT.md`.
2. Run the motion-aware visual QA loop in [motion-audit.md](../../animation-patterns/references/motion-audit.md) and [ui-verification-loop.md](../../../../../skills/browser-pilot/references/ui-verification-loop.md).
3. Do **not** mark the UI task done until the rendered build passes every gate in `.rune/reference-spec.md`.
