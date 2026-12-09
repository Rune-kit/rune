# Trailer, music, sound, delivery

Part of [cinematic-scenes](../../cinematic-scenes.md). Adapted from Michael Heina's threejs-cinematic-skill-for-agents (MIT, see [NOTICE.md](NOTICE.md)). The AudioContext manager, spatial SFX and music crossfade are in [audio-system](../../audio-system.md); this file adds the trailer-specific clock and mix rules.

## Structure

- Cut to the bars of the score (60 BPM → 4 s bars). Map the music first (quiet pulse, drops, climax, re-hits, fade), place shots on it, and put the most spectacular move on the climax (for example a spiral up the hero peaking on the hit, with god rays ramping in).
- Typical cut: a wide establishing shot of 8 s, then 4 s moves (chase, crane, orbit, track), a 6 s globe or reveal, a 6 s climax, 4 s of life, an 8 s arc and an 8 s home shot. Adjust to the music, not the other way round.
- Per-shot settings live in one shot table: `dur, fov, dof, mb, punch, tint, vol, shaft, shth, storm, hand`.
- **End card**: the picture fades to black over ~2.8 s through the last hit; the title rises out of black over ~1.8 s, then a subtitle line, by-line and links, then tech credits; hold 7+ s; fade out before the loop. A hard cut to the card feels too fast. Keep ambience under the credits.
- `LOOP = music length + end card`; pad the music buffer with silence to LOOP.

## Music

Use an AI music generator with a composition plan locked to the cut (sections in ms, min 3000 ms each; the source used ElevenLabs Music), or a synthesized score rendered once via `OfflineAudioContext`. Stream it with progress (for the loader), decode, pad to LOOP.

**The audio clock is the master clock** when sound is on:
`T = (ctx.currentTime − outputLatency − when + offset) % LOOP − lag`. Start the AudioContext synchronously inside the click, and race `ctx.resume()` with a 2.5 s timeout (some phones never settle it).

## Ambience and effects

- Looping beds (wind, air, leaves) whose gains follow the same gust function that bends the grass.
- Cued one-shots `[time, name, level, pan]` with a per-file peak offset so the loudest moment lands on the cue; thunder derived from the lightning list plus a delay. Duck cues under the loudest music drop (×0.4) so the sum stays below 0 dBFS.
- Field recordings usually beat generated SFX for nature; generated SFX are fine for specific creatures. Screen them with an audio-analysis model, then trim, filter and normalise with ffmpeg (`ebur128`, `alimiter`).
- Avoid wing flaps that sound like "pages flipping" and short repeated whooshes on every cut. Prefer low whooshes as pre-laps into cuts and swishes only for real near-passes. Engines must be clearly audible.
- Do **not** use `DynamicsCompressorNode` (make-up gain, flattened dynamics). Use group levels, a soft limit and peak normalisation. Offset simultaneous oscillator starts to avoid phase clicks.

## Page and UI

- Start overlay: "Watch with sound" / "without sound" (browsers need a gesture for audio).
- **Loader**: a spinner and "Loading the scene…" until the **first frames are actually on screen** (count 3 rendered frames; shader compiles take seconds on phones), then the start button. After the click, "Loading NN%" from the streamed music download.
- Bottom bar (auto-hide): play/pause, sound on/off, a seek bar with **ticks at the cuts** and a tooltip "m:ss · N. Shot name", free camera / trailer, fullscreen. Keys: Space, M, C, F, ←/→.
- **Fullscreen**: `requestFullscreen || webkitRequestFullscreen`; on Android lock landscape after entering. **iPhone Safari has no element fullscreen**, so use a pseudo-fullscreen (the stage covers the window, "Turn your phone sideways" in portrait).
- Free camera: WASD/arrows fly, drag to look, Q/E down/up, Shift faster, wheel; touch: one finger looks, two move. The sky refreshes every ~5 s with a crossfade. Input handling patterns: [input-system](../../input-system.md).
- Performance: cap the render at ~1.45 MP, DPR ≤ 2, and let auto-scale change resolution only at cuts. Expensive things that do not change per frame (sky buffer, baked terrain light) are computed once per shot or once per load.
- Head: `<title>`, meta description, Open Graph and Twitter card with a 1200×630 still.

## Delivery

- One HTML file (bundle inlined) plus audio files. Any static host works (GitHub Pages, Netlify, your own site).
- Snapshot `src` and the build into `versions/vN/` before risky changes; keep the approved build as the *base* at its own URL. Put each round of experiments at a separate URL; publish to the public address only when asked.
- A version in a subfolder reusing the parent's audio needs `<base href="/<path>/">` and `noindex`.
- Publish the build log (which round changed what); it is the best documentation for the next person.

## Offline 4K render

A real-time page can render a clean 4K master frame by frame on a good GPU (done on an M2 Max in Chrome):

- A separate `render.html` (same bundle) with `?step=1&render=1` and quality overrides (`sky=2&shadow=8192`).
- **Step mode**: the page advances trailer time by exactly 1/24 s per frame (everything is a function of `T`).
- **Sub-frames**: N per frame over a 180° shutter, with reprojection motion blur filling the gaps (`mbScale = 1/N + (mb−1)`, cap 64, max 70 px × scale).
- **Encode in the browser**: GPU pack to I420P10 (BT.709 limited) → WebCodecs VP9 profile 2 (`vp09.02.51.10.01.01.01.01.00`, `bitrateMode: 'quantizer'`, q 10; VBR was blocky) → webm-muxer in 24 s parts, written straight to a folder the user picks (File System Access API; it needs one click from the user).
- **End card and audio**: draw the DOM end card onto a canvas texture per frame; mix audio with an `OfflineAudioContext` (music + ambience at 50 Hz updates) into a float WAV.
- **Final encode with ffmpeg** in 2 s / 48-frame chunks with `.done` markers (resumable). **Encode each chunk straight to MP4** and join with the concat demuxer `-c copy`: concatenating raw Annex-B HEVC/H.264 loses B-frame timestamps and plays with frames jumping back.
- Deliverables: an H.265 10-bit master (~60 Mbps) and an H.264 for social (AAC 320k after `alimiter=limit=0.891`).
- Write outputs to the user's chosen drive; ask before using the system disk.
- **One folder click per session**: after the user picks the folder once, store the `FileSystemDirectoryHandle` in IndexedDB (it is structured-cloneable); a later page on the same origin reads it back and `queryPermission` usually still says `granted`, so the next render needs no click. Write each render into its own subfolder.
- **Throttling**: Chrome slows a render tab that is not in front (6 s instead of 0.3 s per frame). Keep it in front.
- **Agent shells may not keep background jobs**: encode in chunks that finish within one command (2 s chunks, `.done` markers), and write chunks to the output drive, not the agent's small scratch disk.
