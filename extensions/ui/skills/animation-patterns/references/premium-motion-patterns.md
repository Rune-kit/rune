# animation-patterns — premium motion & interaction pattern library

> Reference for `animation-patterns.md`, `component-patterns.md`, and `skills/design/SKILL.md`.
> All recipes are original, obey `skills/design/MOTION-CRAFT.md` (frequency gate, `ease-out` arrival / `ease-in` departure, never `scale(0)`, interruptible, compositor-only), and ship with concrete numbers across **Motion (`motion/react`)**, **CSS**, **Radix Primitives**, **GSAP + Flip**, **Anime.js v4**, and **Svelte 5**.
>
> **Open-source pattern attributions (specs & recipes distilled; no source vendored):**
> - [motiondivision/motion](https://github.com/motiondivision/motion) (MIT) — primary React recipe target (`motion/react`: `AnimatePresence`, `LayoutGroup`, `layoutId`, `MotionConfig`, springs).
> - [magicuidesign/magicui](https://github.com/magicuidesign/magicui) (MIT) — distilled premium effect recipes and parameters (§13).
> - [radix-ui/primitives](https://github.com/radix-ui/primitives) (MIT) — overlay interaction/a11y behavior, `data-state` / `data-side` animation hooks, and origin CSS vars (§2, §4, and `component-patterns/references/state-matrix.md`).
> - [pacocoursey/cmdk](https://github.com/pacocoursey/cmdk) (MIT) — command palette structure and instant keyboard interaction pattern (§5).
> - [juliangarnier/anime](https://github.com/juliangarnier/anime) (v4, MIT) — non-React timeline (`createTimeline`) and `stagger()` recipes (§3, §8).
> - [apache/echarts](https://github.com/apache/echarts) (Apache-2.0) — chart motion and theming pointer (§14).

## Canonical Curve & Duration Tokens

Define one shared motion token layer so every surface speaks the same physical language:

```css
:root {
  /* Curves */
  --ease-expo-out: cubic-bezier(0.22, 1, 0.36, 1);     /* decisive arrival, page/panel enter */
  --ease-out-strong: cubic-bezier(0.23, 1, 0.32, 1);   /* popovers, menus, tactile controls */
  --ease-in-out: cubic-bezier(0.65, 0, 0.35, 1);       /* on-screen morphs, FLIP, theme reveal */
  --ease-drawer: cubic-bezier(0.32, 0.72, 0, 1);       /* drawers & mobile sheets */
  --ease-exit: cubic-bezier(0.45, 0, 0.9, 0.35);       /* clean departure */

  /* Durations */
  --dur-micro: 140ms;
  --dur-popover: 220ms;
  --dur-panel: 420ms;
  --dur-morph: 500ms;
  --dur-exit-ratio: 0.65; /* exits run ~60-70% of enter duration */
}

@media (prefers-reduced-motion: reduce) {
  :root {
    --dur-micro: 1ms;
    --dur-popover: 120ms;
    --dur-panel: 160ms;
    --dur-morph: 1ms;
  }
}
```

---

## 1. Shared-Element / FLIP Panel Morph

**Use for**: list ↔ grid toggles, card expanding into detail panel, kanban card moving across columns.
**Spec**: `450–550ms`, `--ease-in-out` / GSAP `expo.inOut`, optional `25–35ms` stagger across sibling tiles. Never animate `width`/`height` directly — invert geometry with FLIP.

**Motion (`motion/react`, MIT — primary React recipe)**
```tsx
import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from 'motion/react';

export function MorphingPanel({ selectedId, items, onSelect }) {
  const reduced = useReducedMotion();
  const transition = reduced ? { duration: 0.01 } : { type: 'spring', stiffness: 360, damping: 34, mass: 0.9 };
  return (
    <LayoutGroup>
      <div className="grid">
        {items.map((item) => (
          <motion.button key={item.id} layoutId={`panel-${item.id}`} transition={transition} onClick={() => onSelect(item.id)}>
            <motion.span layout="position">{item.title}</motion.span>
          </motion.button>
        ))}
      </div>
      <AnimatePresence>
        {selectedId && (
          <motion.div layoutId={`panel-${selectedId}`} transition={transition} className="detail-panel" />
        )}
      </AnimatePresence>
    </LayoutGroup>
  );
}
```

**GSAP Flip (non-React / Svelte / Vanilla)**
```ts
import gsap from 'gsap';
import { Flip } from 'gsap/Flip';
gsap.registerPlugin(Flip);

export function morphLayout(selector: string, mutateDom: () => void, reduced = false) {
  if (reduced) { mutateDom(); return; }
  const state = Flip.getState(selector, { props: 'borderRadius,opacity' });
  mutateDom();
  Flip.from(state, {
    duration: 0.52,
    ease: 'expo.inOut',
    stagger: 0.03,
    absolute: true,   // prevents sibling reflow jumps during flight
    nested: true,     // keeps nested card children from skewing
    scale: true,
    onComplete: () => gsap.set(selector, { clearProps: 'transform,willChange' }),
  });
}
```

**Svelte 5** — use `svelte/animate` `flip` (`animate:flip={{ duration: reduced ? 0 : 480, easing: cubicInOut }}`) for reorders and `crossfade` for two-container transfers.

---

## 2. Popover & Notification Open / Close

**Use for**: notification bell menu, account menu, action popovers, filter dropdowns.
**Spec**:
- **Origin**: always anchor `transform-origin` to the trigger (Radix exposes `--radix-popover-content-transform-origin` and `--radix-dropdown-menu-content-transform-origin`).
- **Enter**: `opacity: 0 → 1`, `scale: 0.92 → 1`, `translateY: -6px → 0`, `220–280ms`, `--ease-out-strong`.
- **Exit**: `opacity: 1 → 0`, `scale: 1 → 0.95`, `140–170ms`, `--ease-exit`.
- **Menu items**: stagger `30–40ms` (`opacity 0→1`, `y: 6→0`, capped at first 6 visible items).
- **Bell alert feedback**: keyframes `rotate(0 → 14deg → -11deg → 7deg → -3deg → 0)`, `700ms ease-out`, `transform-origin: 50% 10%`.

**Radix Primitives (`radix-ui/primitives`, MIT) + CSS `data-state` / `data-side`**
```css
.popover-content {
  transform-origin: var(--radix-popover-content-transform-origin, top right);
  will-change: transform, opacity;
}
.popover-content[data-state='open'] {
  animation: pop-in var(--dur-popover) var(--ease-out-strong) both;
}
.popover-content[data-state='closed'] {
  animation: pop-out 150ms var(--ease-exit) both;
}
.popover-content[data-side='bottom'] { --pop-y: -6px; }
.popover-content[data-side='top']    { --pop-y: 6px; }

@keyframes pop-in {
  from { opacity: 0; transform: translateY(var(--pop-y, -6px)) scale(0.94); }
  to   { opacity: 1; transform: translateY(0) scale(1); }
}
@keyframes pop-out {
  from { opacity: 1; transform: translateY(0) scale(1); }
  to   { opacity: 0; transform: translateY(var(--pop-y, -6px)) scale(0.95); }
}
```

**Motion (`motion/react`) + Radix `asChild` + `forceMount`** — pair `<AnimatePresence>` with `<Popover.Content forceMount asChild>` wrapping `<motion.div initial={{ opacity: 0, scale: 0.94, y: -6 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.95, y: -4 }} transition={{ duration: 0.22, ease: [0.23, 1, 0.32, 1] }} />`.

**Svelte 5 custom transition**
```ts
export function popoverFly(node: Element, { origin = 'top right', reduced = false } = {}) {
  return {
    duration: reduced ? 120 : 240,
    css: (t: number) => {
      const e = 1 - Math.pow(1 - t, 3);
      return reduced
        ? `opacity: ${t};`
        : `transform-origin: ${origin}; opacity: ${e}; transform: translateY(${(1 - e) * -6}px) scale(${0.94 + 0.06 * e});`;
    },
  };
}
```

---

## 3. Settings Page & Section Transitions

**Use for**: multi-section settings (`Appearance`, `Account`, `Notifications`, `Integrations`), workspace sub-pages.
**Spec**:
- **Out**: current section cards fade `opacity: 1 → 0`, `translateY: 0 → 8px`, `scale: 1 → 0.985`, `160–200ms power2.in` (stagger max `60ms` total).
- **In**: incoming container slides directionally `translateX(dir * 22px → 0)` + `opacity: 0 → 1`, `400–520ms expo.out`; inner rows stagger `35–45ms`.
- **Live theme switch**: `document.startViewTransition()` with a circular clip-path reveal from the toggle center (`550–850ms cubic-bezier(0.65, 0, 0.35, 1)`), falling back to instant swap under `prefers-reduced-motion: reduce` (icon toggle micro-morphs such as sun↔moon rotation follow the same reduced-motion gate).

**Anime.js v4 (`juliangarnier/anime`, MIT — non-React section timeline)**
```ts
import { createTimeline, stagger } from 'animejs';

export function transitionSettingsSection(container: HTMLElement, rows: string, dir = 1, reduced = false) {
  if (reduced) { container.style.opacity = '1'; return; }
  createTimeline({ defaults: { ease: 'outExpo' } })
    .add(container, { opacity: [0, 1], translateX: [dir * 22, 0], duration: 460 })
    .add(rows, { opacity: [0, 1], translateY: [10, 0], duration: 360, delay: stagger(38, { start: 80 }) }, '<<+=80');
}
```

**Theme Circular Reveal (Vanilla / React / Svelte)**
```ts
export function switchThemeWithReveal(toggleEl: HTMLElement, applyTheme: () => void) {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduced || !document.startViewTransition) { applyTheme(); return; }
  const rect = toggleEl.getBoundingClientRect();
  const x = rect.left + rect.width / 2;
  const y = rect.top + rect.height / 2;
  const endRadius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));

  const vt = document.startViewTransition(applyTheme);
  vt.ready.then(() => {
    document.documentElement.animate(
      { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${endRadius}px at ${x}px ${y}px)`] },
      { duration: 680, easing: 'cubic-bezier(0.65, 0, 0.35, 1)', pseudoElement: '::view-transition-new(root)' },
    );
  });
}
```

---

## 4. Drawer & Sheet

**Use for**: inspector panels, task detail drawers, mobile action sheets.
**Spec**:
- **Behavior & a11y** (Radix Dialog pattern): focus trap inside panel, restore focus to trigger on close, Escape + scrim click dismiss, `data-state="open"|"closed"` on overlay and content.
- **Desktop inset drawer** (e.g. `420–460px` wide, `10px` inset, `20–28px` radius):
  - Scrim: `opacity: 0 → 1`, `220ms ease-out`.
  - Panel enter: `translateX(104%) → 0`, `440–560ms --ease-drawer` (or GSAP `expo.out`).
  - Body children: `opacity: 0 → 1`, `translateY: 12px → 0`, `380ms power3.out`, `40ms` stagger after `100ms` delay.
  - Panel exit: `translateX(0 → 104%)`, `260–320ms --ease-exit`.
- **Mobile bottom sheet**: `translateY(100%) → 0`, `420–500ms --ease-drawer`; drag-to-dismiss tracks pointer 1:1, rubber-bands above top (`offset * 0.25`), closes if dragged `> 35%` height or release velocity `> 500px/s`.

**Motion (`motion/react`)**
```tsx
<motion.aside
  initial={reduced ? { opacity: 0 } : { x: '104%' }}
  animate={reduced ? { opacity: 1 } : { x: 0 }}
  exit={reduced ? { opacity: 0 } : { x: '104%' }}
  transition={{ duration: reduced ? 0.15 : 0.46, ease: [0.32, 0.72, 0, 1] }}
/>
```

---

## 5. Command Palette (`⌘K`)

**Pattern attribution**: [pacocoursey/cmdk](https://github.com/pacocoursey/cmdk) (MIT) — composable `Command.Dialog`, `Command.Input`, `Command.List`, `Command.Group`, `Command.Item` with `[data-selected="true"]` keyboard highlight and built-in fuzzy scoring.
**Frequency rule** (per `MOTION-CRAFT.md`): keyboard-triggered `⌘K` is a 100+/day power action.
- **Keyboard trigger (`⌘K` / `Ctrl+K`)**: **0ms open/close** (instant mount/unmount). Never make keyboard users wait on a dialog bounce.
- **Pointer trigger** (clicking the search pill): subtle `120–150ms` scrim fade + `scale(0.97 → 1)` + `opacity: 0 → 1` (`--ease-out-strong`).
- **Filtering & selection**: **0ms** row filtering; highlight `[cmdk-item][data-selected="true"]` with an instant or `80ms` background tint — never animate list height or row positions while typing.

---

## 6. Toast Stack

**Use for**: confirmations, Undo after swipe-archive or delete, background job status.
**Spec**:
- **Spatial consistency**: enter and exit along the **same edge** (e.g. bottom-right `translateY(16px) scale(0.95) → 0, 1`).
- **Enter**: `280–340ms`, spring `{ stiffness: 420, damping: 32 }` or `--ease-expo-out`.
- **Stacking** (collapsed): front toast `i = 0`, behind toasts `translateY(-10px * i) scale(1 - 0.05 * i)`, `opacity: 1 - 0.15 * i`; expand to full gap on hover/focus.
- **Swipe dismiss**: drag horizontally 1:1; commit dismiss past `80px` or velocity `> 400px/s`, then slide out `220ms --ease-exit` and collapse slot smoothly.
- **Accessibility**: `role="status"` / `aria-live="polite"` (never steal focus); pause auto-dismiss timer on hover or focus-within.

---

## 7. Tab & Segmented Indicator Slide

**Use for**: top nav underline, sidebar active pill, segmented controls, theme toggle thumb, mobile bottom tab bar.
**Spec**: one shared indicator glides between items instead of fading separate backgrounds.
- **Motion (`motion/react`)**: render `<motion.span layoutId="active-tab-pill" transition={{ type: 'spring', stiffness: 480, damping: 36 }} />` inside the active tab button.
- **Liquid stretch technique (`clip-path: inset`)**: clip a single overlay to the active item's `inset(top right bottom left round radius)`. Animate the **leading edge faster** (`320–360ms power3.out`) and the **trailing edge slightly slower** (`480–540ms power3.inOut`) so the pill stretches in transit and settles cleanly.

**GSAP Stretchy `clip-path` Indicator**
```ts
import gsap from 'gsap';

export function glideIndicator(
  indicator: HTMLElement,
  target: HTMLElement,
  container: HTMLElement,
  radius = '10px',
  reduced = false,
) {
  const c = container.getBoundingClientRect();
  const r = target.getBoundingClientRect();
  const clip = `inset(${r.top - c.top}px ${c.right - r.right}px ${c.bottom - r.bottom}px ${r.left - c.left}px round ${radius})`;
  if (reduced) { gsap.set(indicator, { clipPath: clip }); return; }
  gsap.to(indicator, { clipPath: clip, duration: 0.42, ease: 'power3.out', overwrite: 'auto' });
}
```

---

## 8. List & Grid Stagger

**Use for**: initial dashboard cards, settings rows, notification items, below-the-fold reveals.
**Spec**:
- **Reading-order grid cascade**: `delay = Math.min(row * 90 + col * 65, 650)` ms — prevents bottom-right items from arriving painfully late.
- **Card reveal**: `opacity: 0 → 1`, `translateY: 20px → 0`, `scale: 0.97 → 1`, `480–650ms --ease-expo-out`.
- **Inner rows** (`li`, `tr`): `opacity: 0 → 1`, `translateY: 8px → 0`, `320–420ms ease-out`, stagger `35–50ms`, **cap stagger at 10–12 items** (items beyond index 11 enter together at the cap delay).
- **Below the fold**: trigger once via `IntersectionObserver({ rootMargin: '0px 0px -8% 0px' })`; never re-hide on scroll up.

**Anime.js v4 (`juliangarnier/anime`, MIT — non-React grid stagger)**
```ts
import { animate, stagger } from 'animejs';

export function revealGrid(selector: string, cols: number, rows: number, reduced = false) {
  if (reduced) return;
  animate(selector, {
    opacity: [0, 1],
    translateY: [20, 0],
    scale: [0.97, 1],
    duration: 520,
    ease: 'outExpo',
    delay: stagger(65, { grid: [cols, rows], from: 'first' }),
  });
}
```

---

## 9. Hover & Press Micro-Interactions

**Gate rule**: wrap **all** hover transforms in `@media (hover: hover) and (pointer: fine)` so touch devices never get stuck in hover states.

| Interaction | Properties | Duration & Easing | Notes |
|---|---|---|---|
| **Card lift** | `translateY(-3px)` + subtle shadow bloom | `280–380ms --ease-expo-out` | Keep lift ≤ 4px; never scale cards > 1.02 |
| **Button press** | `scale(0.97)` on `:active` | `100–120ms ease-out` | Immediate tactile feedback on every clickable control |
| **Magnetic CTA** | `x = dx * 0.2`, `y = dy * 0.25` | `gsap.quickTo` `400ms power3.out` | Primary CTA only; snap back to `0,0` on `pointerleave` |
| **Icon nudge** | `translateX(3px)` on trailing arrow | `200ms --ease-out-strong` | Signals directional navigation |
| **Swipe row** | pointer drag 1:1, rubber-band `* 0.35` past threshold | snap `420ms back.out(1.3)`, archive `260ms power2.in` | Always pair archive with an Undo toast |

---

## 10. Spring Presets

Pick by physical weight and frequency — **avoid bounce on 100+/day utility controls**:

| Preset | Motion (`stiffness / damping / mass`) | Svelte 5 `Spring` (`stiffness / damping`) | GSAP / Anime v4 Equivalent | Use for |
|---|---|---|---|---|
| **`snappy`** | `500 / 38 / 0.8` | `0.28 / 0.88` | `0.24s power3.out` | Segmented indicator, toggles, checkboxes |
| **`tactile`** | `380 / 30 / 1.0` | `0.20 / 0.78` | `0.36s expo.out` | Popovers, cards, hover returns |
| **`smooth`** | `280 / 32 / 1.0` | `0.14 / 0.85` | `0.48s expo.inOut` | FLIP layout morphs, drawers, sheets |
| **`bouncy`** | `340 / 20 / 0.9` | `0.18 / 0.58` | `0.50s back.out(1.45)` | First-time badges, empty-state delight, celebratory toast |
| **`drawer`** | `320 / 34 / 1.0` | `0.16 / 0.86` | `0.48s expo.out` | Side drawers, mobile bottom sheets |

---

## 11. Reduced-Motion Fallbacks

Honoring `prefers-reduced-motion: reduce` (and an optional app-level `data-motion="calm"` attribute) is **mandatory in both CSS and JS**:

1. **CSS**: collapse spatial transforms and ambient loops inside `@media (prefers-reduced-motion: reduce)` and `[data-motion="calm"]`; keep short `120–180ms` opacity fades so state changes stay legible.
2. **Motion (`motion/react`)**: wrap app root in `<MotionConfig reducedMotion="user">` and gate custom `y`/`x`/`scale` props with `useReducedMotion()`.
3. **GSAP & Anime.js v4**: route every duration through `const dur = (ms: number) => (isReduced() ? 0 : ms);` and skip `Flip.from`, magnetic `quickTo`, and `startViewTransition`.
4. **Svelte 5**: pass `reduced` from a reactive `matchMedia('(prefers-reduced-motion: reduce)')` store into custom transitions and `animate:flip={{ duration: reduced ? 0 : 480 }}`.

---

## 12. Performance Rules

- **Compositor-only properties**: animate only `transform`, `opacity`, and `clip-path`. Never animate `width`, `height`, `top`, `left`, `margin`, `padding`, or large `box-shadow` blurs per frame (animate opacity on a pseudo-element shadow instead).
- **Use FLIP for geometry**: when layout changes (list↔grid, accordion, reorder), measure before/after rects and animate `transform`, then clear inline styles on complete.
- **`will-change` hygiene**: apply `will-change: transform, opacity` only while animating and remove on `onComplete` / `transitionend` — permanent `will-change` bloats GPU memory and blurs text.
- **Interruptibility**: every transition must be cancellable mid-flight (`gsap` `overwrite: 'auto'`, CSS transitions, or spring velocity preservation) — never lock input during a cosmetic animation.
- **Concurrency & INP**: animate at most ~12 visible elements simultaneously; keep main-thread work under 8ms per frame so INP stays `≤ 200ms` and 60/120fps displays stay jank-free.

---

## 13. Distilled Premium Effects (`magicuidesign/magicui`, MIT)

Use these sparingly on marketing heroes, pricing spotlights, and celebratory states — **never** stack multiple ambient effects on dense workspace screens.

| Effect | Core Mechanism | Key Parameters | Reduced-Motion Rule |
|---|---|---|---|
| **BlurFade** | Enter with `opacity: 0→1`, `translateY: offset→0`, `filter: blur(6px→0)` | `duration: 400ms`, `offset: 6px`, `blur: 6px`, `delay: 40ms + i*step` | Drop blur & offset; `150ms` opacity fade only |
| **BorderBeam** | Masked light segment travelling around card perimeter via `offset-path` | `size: 50px`, `duration: 6s`, `borderWidth: 1px` | Pause/hide beam; static hairline border |
| **MagicCard Spotlight** | Radial gradient (`200px`) follows pointer via spring-smoothed coords | `gradientSize: 200px`, spring `{ stiffness: 250, damping: 30, mass: 0.6 }` | Disable on touch (`pointer: coarse`) & reduced motion |
| **ShimmerButton** | Conic-gradient spark rotating behind masked button border | `shimmerDuration: 3s`, `active:translate-y-px` | `motion-reduce:hidden` on spark layer |
| **NumberTicker** | Spring counter triggered once when KPI scrolls into view | spring `{ stiffness: 100, damping: 60 }`, `once: true` | Render final value immediately |
| **AnimatedList** | Live activity feed inserting items at top with spring scale/opacity | item spring `{ stiffness: 350, damping: 40 }`, `delay: 1000ms` | Static insertion without scale spring |
| **Dock Magnification** | Pointer-proximity icon scale curve across horizontal bar | `size: 40px`, `magnification: 60px`, `distance: 140px` | Fine pointer only; disable magnification under reduced motion |

---

## 14. Chart Motion & Theming Pointer (`apache/echarts`, Apache-2.0)

When rendering data visualizations with Apache ECharts:
- **Motion defaults**: set `animationDuration: 650`, `animationEasing: 'cubicOut'`, `animationDurationUpdate: 350`, and enable `universalTransition: true` when morphing between chart types (e.g. bar ↔ pie).
- **Theming**: register brand light/dark token themes via `echarts.registerTheme('brand-light', ...)` so chart surfaces, grid hairlines, and tooltips share your design-system CSS tokens.
- **Reduced motion**: pass `animation: !prefersReducedMotion` in the root chart option so updates snap cleanly without sweeping bars/lines.
