# animation-patterns — motion audit for web UI

> Reference for `animation-patterns.md`. Use it after adding or changing motion, when a transition "feels off", or before shipping UI motion. It checks the rendered frames, which source review (`skills/review/references/ui-ux-checks.md`) and static perf checks (`skills/perf/SKILL.md` Step 5.5) cannot see.
>
> Ported for Playwright from the motion audit of [anomalyco/rune](https://github.com/anomalyco/rune) (MIT), `scripts/motion-audit/README.md`: its finding list, scenario `expect` contracts, allowlist rules, evidence dumps, and the "check every mid-flight frame" rule from its `AGENTS.md`. Names and thresholds below are adapted for the web; no source code copied.

## Idea

Record one scripted interaction frame by frame, then look at how every tracked element moves between frames. A still screenshot cannot show a pop, a jump, or motion that never stops.

## Record

1. Pin conditions as in [ui-recording.md](../../../../content/skills/video-repurpose/references/ui-recording.md#prepare-a-clean-safe-repeatable-state) (clock, locale, viewport, DPR, fonts, fixtures). Use `reducedMotion: 'no-preference'` for the normal run, then repeat with `reducedMotion: 'reduce'`.
2. Pick the elements to track: the ones that move, appear, disappear, or sit next to those. Give each a stable name (test id or role + name).
3. Replay a saved scenario (same format as the [UI verification loop](../../../../../skills/browser-pilot/references/ui-verification-loop.md#scenario-format)).
4. Step time by a fixed amount per frame (for example 1000/60 ms). Playwright's fake clock (`page.clock.runFor`) advances timers and `requestAnimationFrame`, but **not CSS animations and transitions**. For CSS motion, either record in real time with `requestAnimationFrame` sampling and accept some noise, or pause animations and seek them per frame (`document.getAnimations().forEach(a => a.currentTime = t)`), as ui-recording.md describes.
5. On every frame, record for each tracked element: bounding rect (`getBoundingClientRect()`), computed `opacity`, `visibility`, `transform`, and whether it is in the DOM. Optionally take a screenshot per frame for evidence.

```ts
// Per-frame sample of tracked elements (run after each time step)
const sample = await page.evaluate((ids) => ids.map((id) => {
  const el = document.querySelector(`[data-testid="${id}"]`);
  if (!el) return { id, present: false };
  const r = el.getBoundingClientRect();
  const cs = getComputedStyle(el);
  return { id, present: true, x: r.x, y: r.y, w: r.width, h: r.height,
           opacity: Number(cs.opacity), visibility: cs.visibility, transform: cs.transform };
}), ['dialog', 'toast', 'row-3']);
```

## Findings to look for

Thresholds are starting points to tune per project, not measured limits.

| Finding | What it looks like in the trace |
|---|---|
| `pop-in` / `pop-out` | element appears or disappears at full opacity and size in one frame, with no transition |
| `cut-exit` | element is removed while still partly visible (opacity above 0) |
| `jump` / `step` | position or size changes a lot in one frame while the element is visible on both frames |
| `appear-then-jump` | element mounts in one place, then moves to its real place in the next frame |
| `sibling-jump` | a neighbour that is not animating shifts in one frame because something else changed |
| `overshoot` | element passes its final position and comes back, where no bounce was designed |
| `jiggle` | direction reverses more than once |
| `never-settles` | something is still moving at the end of the recording, or frames keep changing with no input |
| `invisible-work` | animation runs on an element that is transparent, off-screen or covered |
| `reduced-motion-leak` | with `reducedMotion: 'reduce'`, position/size/scale still changes across frames (a fade may be fine) |
| `pixel-jitter` | a stationary element shifts by a fraction of a pixel between frames (visible as shimmering text or edges) |

**Check every mid-flight frame**, not only the frame before and after the animation. Jumps and jitter happen in the middle.

## Expected behaviour per step

Some findings are intended. Let a scenario step say what it should do, so intended behaviour is not reported:

| `expect` | Meaning |
|---|---|
| `instant` | the scoped elements should land within a frame or two (for example a keyboard shortcut that must not animate); pops there are intended |
| `smooth` | after the input, the element should travel over several frames, not in one |
| `follow` | during a drag, the element should move 1:1 with the pointer |
| `leaves` | the named element is the one that leaves, not a sibling (index keys often remove the wrong row) |

## Allowlist discipline

When a finding is accepted on purpose, record it in an allowlist file instead of ignoring it:

- every entry names the finding, the element, the scenario (or cells) it applies to, and a **reason**;
- cap how many occurrences it covers, so a new occurrence still fails;
- report allowlist entries that matched nothing, and remove them.

```json
[
  { "finding": "pop-in", "element": "caret", "scenario": "editor-typing", "max": 20, "why": "caret blink is a step by design" }
]
```

## Evidence

For each finding, save the frames around it: a strip of screenshots (for example 3 frames before to 3 after) and the per-frame values of the element. Findings decide the verdict; the strip only helps read them. Report a table (finding, element, frame, scenario, allowed?) and file paths, not pasted images.

## Reduced motion

Run the same scenario with `reducedMotion: 'reduce'`. Movement, parallax and scale should be gone or replaced by a short fade; `animation-patterns.md` Step 3 lists the source checks. A reduced-motion branch that exists in CSS but is bypassed by JS animation shows up here as `reduced-motion-leak`.

## Reference-Spec Comparison & Motion Quality Scorecard

When a reference teardown spec (`.rune/reference-spec.md`, produced by [reference-teardown.md](../../design-decision/references/reference-teardown.md)) exists, compare your rendered build against it before shipping:

1. **Capture before / mid-flight / after frames** at the same viewport, theme, and timestamps as the reference (e.g. `before.png`, `t-0080ms.png`, `t-0160ms.png`, `t-0260ms.png`, `t-0400ms.png`, `t-0600ms.png`, `after.png`), using `teardown-probe.mjs` or your Playwright verification scenario.
2. **Compare layout AND motion** — check alignment, spacing, radii, and contrast on the still frames, AND score the transition on the 5-dimension rubric below (0–2 each, max 10):

| Dimension | 0 (Fail) | 1 (Partial) | 2 (Match) |
|---|---|---|---|
| **Timing fidelity** | > 40% off spec or wrong enter/exit ratio | Within 20–40% of spec | Within ±20% of spec; exits ~60–70% of enters |
| **Easing & feel** | Linear / default `ease` where spec uses strong curve or spring | Right family, visibly sluggish or overly bouncy | Matches spec curve/spring feel across mid-flight frames |
| **Choreography & origin** | Wrong `transform-origin`, missing stagger, or simultaneous pop | Origin right, stagger or reading order off | Origin, reading-order stagger, and enter/exit symmetry match spec |
| **Jank & compositor cleanliness** | Layout-thrashing properties (`width`/`height`/`top`/`left`), `jump`, or `sibling-jump` | Minor subpixel jitter or leftover `will-change` | Compositor-only (`transform`, `opacity`, `clip-path`), zero unallowed findings |
| **Reduced-motion compliance** | `reduced-motion-leak` (spatial travel/FLIP still runs) | CSS reduced, JS/GSAP/Motion still moves | Both CSS and JS respect `prefers-reduced-motion: reduce` (and calm mode) |

### Explicit "Not Done Until It Matches the Spec" Gates

Do **not** report the UI motion task as complete until **all** of these pass:
- **Zero unallowed severe findings**: no `pop-in`, `cut-exit`, `jump`, `appear-then-jump`, `sibling-jump`, `never-settles`, or `reduced-motion-leak`.
- **Score gate**: Motion Quality Scorecard **≥ 8 / 10** with **no dimension scored 0**.
- **Layout parity**: before/after frames match the design tokens and component states without overflow, clipped labels, or broken contrast.
- **Re-verified after fix**: every fix is followed by a fresh capture from the same pinned start state.

## Done when

- [ ] Scenario recorded frame by frame with pinned conditions, normal and reduced motion
- [ ] Before, mid-flight, and after frames captured and inspected for every tracked element
- [ ] Findings listed with element, frame and scenario; intended ones covered by `expect` or a reasoned allowlist
- [ ] Compared against `.rune/reference-spec.md` (when present): Motion Quality Scorecard ≥ 8/10, no 0s, layout parity verified
- [ ] Evidence strips saved for each finding; stale allowlist entries removed
- [ ] Fixes re-checked by re-running the same scenario — **not done until it matches the spec**
