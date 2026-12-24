# Recording the real app UI for feature videos

Part of [video-repurpose](../../video-repurpose.md), Mode B. A feature video must show the product doing the thing, from the product itself: scripted, repeatable captures of the **real UI** with fixture data, not screenshots of a mock-up. Shots go into the shot list in [trailer-pipeline.md](trailer-pipeline.md) and are encoded with [render-and-encode.md](render-and-encode.md). For a 3D product object instead of a UI see `@rune/ui` → `landing-patterns` → `references/cinematic-hero.md`.

## Pick the capture method

| Method | Good for | Limits |
|---|---|---|
| **Frame capture** (screenshots at a fixed step, below) | Marketing and feature videos: exact fps, sharp at 2× DPR, repeatable, can be re-rendered after a UI change | Slower; needs a script. CSS animations are not driven by the fake clock (see the notes) |
| **Playwright `recordVideo`** | Quick evidence, bug repro, rough cuts, review clips | Real time, **25 fps VP9 WebM**, no cursor, frames can stutter when the machine is busy; not a master |
| **Screen recorder** (OBS, QuickTime, ScreenCaptureKit) | One-off human walkthroughs with voice | Not repeatable; leaks notifications, tabs, real data |

Default to frame capture for anything that will be published.

## Prepare a clean, safe, repeatable state

- **Fixture data only.** Seed a demo workspace (invented names, `example.com` addresses, round-looking numbers that still look real); stub network calls with `page.route` or run against a seeded local database. **Never record a real customer's data, real emails, tokens, API keys, or a logged-in personal account.** Blur or avoid anything you cannot guarantee is fake, and check the frames before publishing.
- **Pin everything that varies**: fixed clock (`page.clock.install({ time })`), `timezoneId`, `locale`, `colorScheme`, `reducedMotion: 'no-preference'` (the video should show the real motion), a fixed viewport and `deviceScaleFactor: 2` for crisp text. Hide dev overlays, cookie banners, toasts you did not script, the scrollbar, and the text caret.
- **Sign in by storage state**, not by typing credentials on camera: create a demo user, save `storageState`, load it with `browser.newContext({ storageState })`. Credentials stay out of the script and out of the frames.
- Start each take from the same state (fresh database seed or snapshot) so a re-take is identical.
- Fonts: wait for `document.fonts.ready`. Animated charts: wait until the data-render animation has finished, or capture it deliberately.

## Frame capture script

Drives the app, adds a visible cursor (the browser never draws one into screenshots), takes one screenshot per output frame, and advances the page clock by exactly `1000 / fps` ms between frames. Tested with `playwright-core` and Chrome; adapt the selectors and the script at the bottom.

```js
// capture-feature.mjs — node capture-feature.mjs   (npm i playwright-core; Chrome installed or `npx playwright install chromium`)
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';

const FPS = 30, W = 1280, H = 720, URL = 'http://localhost:3000/demo';
const browser = await chromium.launch();                                      // add executablePath for a system Chrome
const ctx = await browser.newContext({
  viewport: { width: W, height: H }, deviceScaleFactor: 2,
  colorScheme: 'light', locale: 'en-US', timezoneId: 'UTC',
  storageState: 'demo-user.json',                                             // pre-made demo session
});
const page = await ctx.newPage();
await page.clock.install({ time: new Date('2026-01-15T09:00:00Z') });         // frozen, controllable time (also fakes timers and rAF)
await page.route('**/api/analytics/**', async (r) => r.fulfill({ json: JSON.parse(await readFile('fixtures/analytics.json', 'utf8')) })); // fixture data
await page.goto(URL);
await page.evaluate(() => document.fonts.ready);

// visible cursor + no caret
await page.addStyleTag({ content: `
  *, *::before, *::after { caret-color: transparent !important; }
  #__cursor { position: fixed; z-index: 2147483647; width: 22px; height: 22px; margin: -4px 0 0 -4px; pointer-events: none;
    background: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><path d='M3 2l7 19 3-8 8-3z' fill='white' stroke='black' stroke-width='1.5'/></svg>") no-repeat; }` });
await page.evaluate(() => {
  const c = Object.assign(document.createElement('div'), { id: '__cursor' }); document.body.append(c);
  document.addEventListener('mousemove', (e) => { c.style.left = e.clientX + 'px'; c.style.top = e.clientY + 'px'; }, true);
});

const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'png', '-i', '-',
  '-vf', `scale=${W}:${H}:flags=lanczos,format=yuv420p`,                        // 2× screenshots → crisp 1× video
  '-c:v', 'libx264', '-crf', '16', '-preset', 'slow', '-movflags', '+faststart', 'feature.mp4'], { stdio: ['pipe', 'inherit', 'inherit'] });

async function frame() {                                                       // write one frame, then advance the app by exactly one frame
  const png = await page.screenshot({ type: 'png', animations: 'disabled', caret: 'hide' });
  if (!ff.stdin.write(png)) await new Promise((r) => ff.stdin.once('drain', r));
  await page.clock.runFor(1000 / FPS);
}
const hold = async (s) => { for (let i = 0; i < s * FPS; i++) await frame(); };
async function moveTo(x, y, s = 0.6) {                                         // eased cursor path, one mouse move per frame
  const [x0, y0] = await page.evaluate(() => { const r = document.getElementById('__cursor').getBoundingClientRect(); return [r.left + 4, r.top + 4]; });
  const n = Math.max(1, Math.round(s * FPS));
  for (let i = 1; i <= n; i++) { const e = (1 - Math.cos((Math.PI * i) / n)) / 2; await page.mouse.move(x0 + (x - x0) * e, y0 + (y - y0) * e); await frame(); }
}
async function clickOn(selector) {
  const b = await page.locator(selector).boundingBox();
  await moveTo(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
}

// ---- the scripted feature shot ----
await hold(0.5);                                   // establishing beat
await clickOn('[data-testid="new-report"]');
await hold(1.5);                                   // let the result be read
ff.stdin.end(); await new Promise((r) => ff.on('close', r)); await browser.close();
```

Notes:
- The fake clock drives `setTimeout`, `setInterval`, `Date` and `requestAnimationFrame`, so app-driven animation advances one frame per shot. **CSS animations and transitions run on the browser's own timeline**: either let `animations: 'disabled'` finish them, or seek them yourself before each screenshot (`document.getAnimations().forEach(a => (a.currentTime = t))`).
- A page that polls the server on a timer needs its requests routed to fixtures, or the capture will fetch live data.
- Typing: use `page.keyboard.type(text, { delay: 0 })` and call `frame()` between characters for a visible typing effect (≈ 60–90 ms per character looks natural).
- Zooming into a region (the "camera" over a UI): capture at 2× and crop/scale per shot in ffmpeg (`zoompan` or a `crop` expression), or add a CSS `transform` on a wrapper for a single deterministic move.
- Scroll: `page.mouse.wheel(0, dy)` in small steps, one per frame, eased; never jump.
- Dark and light, desktop and mobile versions are separate takes: change `colorScheme`, `viewport` and `isMobile`/`hasTouch`.

## Quick clips with `recordVideo`

```js
const ctx = await browser.newContext({
  viewport: { width: 1280, height: 720 },
  recordVideo: { dir: 'recordings/', size: { width: 1280, height: 720 } },    // size defaults to the viewport scaled down to fit 800×800
});
const page = await ctx.newPage();
const video = page.video();
// … drive the page …
await ctx.close();                                    // the file is finalised on close
console.log(await video.path());                      // recordings/<id>.webm  (VP9, 25 fps, no cursor)
```

Convert for review with `ffmpeg -i in.webm -c:v libx264 -crf 20 -pix_fmt yuv420p -movflags +faststart review.mp4`. It is fine for a bug clip or a rough cut; for a published feature video re-capture with the frame script.

## Compose the feature video

1. One scripted take per shot, each 3–6 s: start still for ~0.5 s, one action, hold on the result for the time to read it.
2. Add on-screen callouts and captions from the shot list, not baked into the app: draw them as an overlay layer (HTML in the same page for capture, or ffmpeg `drawtext`/`overlay`) so they can be edited without a re-capture.
3. Put the clips on the music with the cut table from [trailer-pipeline.md](trailer-pipeline.md); speed the boring middle up (e.g. `setpts=PTS/1.5`), never the result the viewer needs to read.
4. Encode and export the 16:9, 9:16 and 1:1 versions with [render-and-encode.md](render-and-encode.md). For 9:16, re-capture with a phone viewport (`isMobile: true`) instead of cropping a desktop frame.
5. Rebuild the video from the script whenever the UI changes: the capture script, fixtures, shot list, music file and licence file live in the repo (for example `marketing/video/`), so a new release means one command, not a new recording session.

## Tighter, repeatable clips

> Ideas ported for Playwright from the clip capture flags of [anomalyco/rune](https://github.com/anomalyco/rune) (MIT), `crates/rune/README.md` → "Recording clips" (`--until-idle`, `--crop`, slow motion via a higher capture rate, `--clip-out`).

- **Stop when idle.** Instead of a fixed hold, keep capturing frames after the last scripted action until nothing changes for a set time (for example 0.4 s), with a maximum duration as a safety cap. Detect "nothing changes" by comparing consecutive frames (or the bounding boxes of animated elements) once all scheduled actions are done. This avoids both cut-off endings and long frozen tails.
- **Crop to one element.** For a close-up of one control, clip the capture to that element's box (`page.screenshot({ clip })` or `locator.screenshot()`), or capture full size and crop in ffmpeg. Lock the crop to the box at the first captured frame so the frame does not jump while the element animates, and keep width and height even for H.264.
- **Slow motion.** Capture more frames per second of app time than the playback rate: step the clock by `1000 / 240` ms per frame but encode at 60 fps, which plays 4× slower without duplicated frames. For CSS animations, seek them per frame (see the notes above), because the fake clock does not advance them.
- **Sidecar JSON.** Write a small JSON next to each clip: shot name, viewport and pixel size, crop box, capture fps and playback fps, frames written, duration, the frame index of each scripted action (marks), and the frame where the UI went idle. The edit then places cuts and captions from the marks instead of scrubbing the video.

```js
// Idle stop inside the frame loop (after the last scripted action)
let same = 0, prev = null;
const quietFrames = Math.round(0.4 * FPS), maxFrames = 8 * FPS;
for (let i = 0; i < maxFrames; i++) {
  const boxes = await page.evaluate(() => [...document.querySelectorAll('[data-shot-track]')]
    .map((e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return [r.x, r.y, r.width, r.height, cs.opacity, cs.transform].join(','); }).join('|'));
  await frame();
  same = boxes === prev ? same + 1 : 0; prev = boxes;
  if (same >= quietFrames) break;
}
```

Mark the elements whose motion should keep the clip running with `data-shot-track`, or compare screenshot hashes when tracking elements is impractical. Looping ambient motion never goes idle; use a fixed hold for those shots.

## Done when

- [ ] Only fixture data and a demo account appear; frames reviewed for emails, names, keys, URLs and notifications
- [ ] Clock, locale, timezone, viewport, DPR and colour scheme pinned; the take is repeatable
- [ ] Cursor visible; no caret, dev overlay or banner; text crisp at the final size
- [ ] Each shot holds long enough on its result to be read; callouts and captions are separate editable layers
- [ ] Capture script, fixtures and shot list committed so the video can be regenerated
