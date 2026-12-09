# Deterministic render in headless Chrome, then encode with ffmpeg

Part of [video-repurpose](../../video-repurpose.md), Mode B. Use it when a page (a three.js scene, an animated UI, a canvas, CSS/DOM motion) must become a video: the page is **seeked** to exact times and captured frame by frame, so the result does not depend on how fast the machine is. The WebCodecs/4K-master variant used for the original cinematic trailer is in `@rune/gamedev` → `cinematic-scenes` → `references/trailer-delivery.md` (Offline 4K render); this file is the portable version that needs only Chrome and ffmpeg. The script, shot list and music come from [trailer-pipeline.md](trailer-pipeline.md).

## 1. Make the page deterministic

The page must be a pure function of time `T`:

- One entry point: `window.__renderFrame(T)` draws everything for time `T` (seconds) and returns when the pixels are final. Add `window.__ready` (a promise) that resolves after fonts, images and shaders are ready.
- **Banned in render mode**: `Date.now()`, `performance.now()`, `requestAnimationFrame` deltas, `Math.random()`, `setTimeout`-driven animation, accumulated `dt`. Use `T`, a seeded PRNG (e.g. mulberry32) and `frame / fps`.
- CSS and Web Animations: pause and seek instead of letting them run: `document.getAnimations().forEach(a => { a.pause(); a.currentTime = T * 1000; })`.
- `<video>` elements: set `currentTime` and await `seeked` (or `requestVideoFrameCallback`) before capture.
- Wait for `document.fonts.ready`, `img.decode()`, and — for WebGL — `await renderer.compileAsync(...)` plus **3 rendered frames** before frame 0 (shader compiles take seconds on some machines).
- Particles, grass, smoke: simulate from `T` (or step a fixed-dt simulation from 0 to `T` with a seed), never from wall-clock deltas.
- WebGL: capture in the same task as the draw call, or create the context with `preserveDrawingBuffer: true`; otherwise `toDataURL` can return a cleared buffer.

**Fixed timestep.** `t_i = i / fps`, `i = 0 … round(duration × fps) − 1`. Choose `fps` once (24 for film look, 30 for UI demos, 60 for scroll/UI smoothness) and write it in the shot table.

**Sub-frame motion blur.** For each output frame render `N` sub-frames spread over the shutter angle (`shutter` = 0.5 for 180°) and average them:

```
t(i,k) = (i + shutter * ((k + 0.5) / N − 0.5)) / fps        k = 0 … N−1,  clamped to ≥ 0
```

`N` = 4–8 for UI and DOM motion, 8–16 for fast 3D camera moves; more only if the blur still bands. Two ways to average:

| Way | Use when | How |
|---|---|---|
| ffmpeg `tmix` (below) | 2D/DOM/canvas content, or when it is enough to average in the output colour space | Capture `N × fps` frames, let ffmpeg average each group of `N` |
| In the page | WebGL scenes with an HDR pipeline | Accumulate in a half-float render target in linear light, weight `1/N`, then tone-map once. The depth-aware reprojection blur used in `cinematic-scenes` fills the gaps between sub-frames (`mbScale = 1/N + (mb − 1)`) |

## 2. Capture script (Playwright + ffmpeg pipe)

Runs with `playwright-core` and a system Chrome, writes no frame files (PNG frames are piped), and encodes while capturing. Tested with Chrome and ffmpeg 7; flags can change between Chrome versions, so verify with `chrome://gpu` or `renderer.info`.

```js
// render.mjs — node render.mjs   (npm i playwright-core; Chrome or `npx playwright install chromium`)
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const FPS = 24, SUB = 4, SHUTTER = 0.5, SECONDS = 12, W = 1920, H = 1080;

const browser = await chromium.launch({
  headless: true,
  // executablePath: '/usr/bin/google-chrome',          // omit to use Playwright's Chromium
  args: [
    '--disable-renderer-backgrounding', '--disable-background-timer-throttling',
    '--disable-backgrounding-occluded-windows', '--run-all-compositor-stages-before-draw',
    '--hide-scrollbars', '--mute-audio',
    // WebGL with no GPU (CI, containers): '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'
    // With a GPU: leave the defaults, or '--use-angle=metal' / 'd3d11' / 'vulkan' explicitly
  ],
});
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
await page.goto(pathToFileURL(resolve('scene.html')).href + '?render=1');   // ?render=1 switches the page to step mode
await page.evaluate(() => window.__ready);

const ff = spawn('ffmpeg', [
  '-y', '-loglevel', 'error',
  '-f', 'image2pipe', '-framerate', String(FPS * SUB), '-c:v', 'png', '-i', '-',        // sub-frames in
  '-vf', `tmix=frames=${SUB},select='eq(mod(n\\,${SUB})\\,${SUB - 1})',setpts=N/(${FPS}*TB),` +
         `scale=out_color_matrix=bt709:out_range=tv,format=yuv420p`,                      // average, keep every Nth, tag BT.709
  '-r', String(FPS), '-c:v', 'libx264', '-crf', '16', '-preset', 'slow',
  '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709',
  'silent_master.mp4',
], { stdio: ['pipe', 'inherit', 'inherit'] });

for (let i = 0; i < FPS * SECONDS; i++) {
  for (let k = 0; k < SUB; k++) {
    const t = Math.max(0, (i + SHUTTER * ((k + 0.5) / SUB - 0.5)) / FPS);
    const b64 = await page.evaluate((t) => {
      window.__renderFrame(t);                                                             // draw, synchronously
      return document.querySelector('canvas').toDataURL('image/png').split(',')[1];       // or use page.screenshot for DOM pages
    }, t);
    if (!ff.stdin.write(Buffer.from(b64, 'base64'))) await new Promise((r) => ff.stdin.once('drain', r));
  }
}
ff.stdin.end();
await new Promise((r) => ff.on('close', r));
await browser.close();
```

Notes:
- For DOM/CSS pages, replace the `toDataURL` line by `await page.screenshot({ type: 'png' })` after `__renderFrame(t)` (set `animations: 'disabled'`, `caret: 'hide'`); it is slower but captures everything.
- 4K: set `W×H` to 3840×2160, or render at 1920×1080 with `deviceScaleFactor: 2`. Frames are large; if memory is tight write PNGs to disk in chunks instead of piping.
- Chrome slows tabs that are not in front; keep the window foreground on a desktop, or run headless as above.
- Long renders: encode in chunks that each finish inside one command (e.g. 2 s each, with a `.done` marker), then join with the concat demuxer and `-c copy`; the concat of raw H.264/HEVC streams loses B-frame timestamps, so encode each chunk to MP4 first.
- **Determinism check** before the long run: render frames 0 and 100 twice and compare `sha256sum`. Equal on the same machine means ready. A mismatch means something still reads wall-clock time or an unseeded random. (Different GPUs/drivers can differ by a few bits; render the whole video on one machine.)
- `tmix` averages in the stored colour space; for HDR-heavy 3D accumulate in the page instead.

## 3. Mux, encode and export

Master: the capture above, or any lossless/high-quality intermediate. All commands assume 24 fps and a 16:9 1920×1080 master `silent_master.mp4` plus a final mix `mix.wav`. Always `-movflags +faststart` for web playback (moves the index to the front) and `-pix_fmt yuv420p` for compatibility.

**H.264 for the web, 16:9, 1080p, with audio**

```bash
ffmpeg -y -i silent_master.mp4 -i mix.wav \
  -map 0:v -map 1:a -c:v libx264 -preset slow -crf 20 -profile:v high -level 4.1 -pix_fmt yuv420p \
  -color_primaries bt709 -color_trc bt709 -colorspace bt709 \
  -c:a aac -b:a 192k -ar 48000 -shortest -movflags +faststart demo_16x9.mp4
```

**9:16 (Reels, Shorts, TikTok), 1080×1920.** Best: render the scene again at 1080×1920 with an aspect-aware camera and layout (a centre crop of a 16:9 frame cuts off the subject and the captions). When the source is a flat capture and a crop is acceptable:

```bash
ffmpeg -y -i demo_16x9.mp4 \
  -vf "crop=ih*9/16:ih:(iw-ih*9/16)/2:0,scale=1080:1920:flags=lanczos,setsar=1" \
  -c:v libx264 -preset slow -crf 20 -pix_fmt yuv420p -c:a copy -movflags +faststart demo_9x16.mp4
```

**1:1 (feed posts), 1080×1080**

```bash
ffmpeg -y -i demo_16x9.mp4 \
  -vf "crop=ih:ih:(iw-ih)/2:0,scale=1080:1080:flags=lanczos,setsar=1" \
  -c:v libx264 -preset slow -crf 20 -pix_fmt yuv420p -c:a copy -movflags +faststart demo_1x1.mp4
```

**Smaller web file / background loop (no audio, ≤ ~2 MB)** — 720p, 24 fps, higher CRF, plus WebM:

```bash
ffmpeg -y -i demo_16x9.mp4 -an -vf "scale=1280:-2" -c:v libx264 -preset slow -crf 26 -pix_fmt yuv420p -movflags +faststart loop.mp4
ffmpeg -y -i demo_16x9.mp4 -an -vf "scale=1280:-2" -c:v libvpx-vp9 -b:v 0 -crf 34 -row-mt 1 loop.webm
```

Serve both (`<source type="video/webm">` first, MP4 fallback), with `muted playsinline loop`, a `poster`, and no autoplay under `prefers-reduced-motion`.

**Master for archive/editing** (optional): H.265 10-bit, `-c:v libx265 -crf 14 -preset slow -pix_fmt yuv420p10le -tag:v hvc1`.

Platform notes (check current limits before delivery): keep Shorts/Reels/TikTok cuts at or under the platform's length cap (see the table in Step 7 of [video-repurpose](../../video-repurpose.md)), 30 fps or less is fine for UI footage, and keep the bit-rate sane (CRF 18–22 for 1080p is usually plenty).

## 4. Loudness

Targets: **−14 LUFS integrated, true peak ≤ −1 dBTP** for web and social (platforms normalise to about this level, so louder is not better); **−16 LUFS** is a safe level for voice-led product demos; **−23 LUFS** (EBU R128) for broadcast. Two-pass `loudnorm` on the final mix (music + voice + effects), not on stems:

```bash
# pass 1: measure
ffmpeg -hide_banner -i mix_raw.wav -af loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json -f null - 2>&1 | tail -n 14
# pass 2: apply with the measured values (copy them from the JSON above)
ffmpeg -y -i mix_raw.wav \
  -af "loudnorm=I=-14:TP=-1.5:LRA=11:measured_I=-18.2:measured_TP=-3.1:measured_LRA=7.4:measured_thresh=-28.7:offset=0.3:linear=true:print_format=summary" \
  -ar 48000 mix.wav
# verify the result
ffmpeg -hide_banner -i mix.wav -af ebur128=peak=true -f null - 2>&1 | tail -n 12
```

Duck music under voice before this step. Do not use a heavy compressor to chase loudness; if the true peak overshoots, add `alimiter=limit=0.89` (≈ −1 dBFS) as the last filter. Check the final MP4's audio with `ffprobe` and by ear on phone speakers.

## 5. Quality checks

```bash
ffprobe -v error -show_entries stream=codec_name,width,height,r_frame_rate,pix_fmt,duration:format=bit_rate,size -of default=nw=1 demo_16x9.mp4
ffmpeg -hide_banner -i demo_16x9.mp4 -vf "select='not(mod(n,48))',scale=480:-1,tile=4x3" -frames:v 1 contact.png   # eyeball the whole cut
```

- [ ] Resolution, fps, duration and `pix_fmt=yuv420p` as intended; plays in Safari, Chrome and a phone
- [ ] Frame 0 equals the poster; no black or duplicated frames at the cuts; end card holds ≥ 2 s
- [ ] Motion looks smooth at real speed, not only in stills (look at 5 s of the fastest shot)
- [ ] Loudness −14 LUFS (or the chosen target), true peak ≤ −1 dBTP; audio and picture in sync at the last frame
- [ ] 9:16 and 1:1 cuts checked on their own safe areas; captions not clipped
- [ ] Poster, thumbnail and captions exported ([trailer-pipeline.md](trailer-pipeline.md))
