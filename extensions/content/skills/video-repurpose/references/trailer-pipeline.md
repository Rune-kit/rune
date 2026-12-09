# Trailer and product-demo pipeline: script → shots → cut to music

Part of [video-repurpose](../../video-repurpose.md), Mode B. For a rendered 3D trailer the look comes from `@rune/gamedev` → `cinematic-scenes` (shot table, music clock, post chain); this file is the **production layer around it**: what to say, in which shots, cut to which beats, with which captions and which music licence. Rendering and encoding are in [render-and-encode.md](render-and-encode.md); real-app footage is in [ui-recording.md](ui-recording.md).

## 1. Brief (ask only what decides the build)

Format and length (30 s trailer, 60–90 s product demo, 15 s social cut), where it plays (landing page, YouTube, Reels/TikTok, in-app), aspect ratios, voice-over or music-only, language(s), source (3D scene, real UI, both), and the one thing the viewer should do next. If the brief is silent, default to a 45 s 16:9 master + 9:16 and 1:1 cut-downs, music-only, captions on.

## 2. Script

One message per video. Structure for a product trailer:

| Beat | Share | Job |
|---|---|---|
| Hook | 0–3 s | The most striking frame or the clearest pain. Decide the first 3 s first — it is what the thumbnail, preview and autoplay show |
| Problem or promise | ~15 % | One sentence of text or voice-over |
| Product reveal | ~20 % | The product, large and clear, no UI clutter |
| Proof (2–3 moments) | ~40 % | One feature per shot, shown working: real UI or the real product, never a mock-up of a feature that does not exist |
| Payoff + CTA / end card | ~15 % | The URL or command, the logo, a hold of at least 2 s |

Write the script as spoken or on-screen lines first, then count: ~2.5 words per second for voice-over; on-screen text ≤ 7 words per shot, readable for ≥ 1.5 s plus ~0.25 s per word beyond the first four. Only claim what the product does today.

## 3. Shot list and storyboard

One table is the single source of truth — render, cut and captions all read it. For a rendered scene it is the shot table of `cinematic-scenes` extended with the production columns.

| # | Start (s) | Dur (s) | Bars/beats | Picture (source: 3D / UI capture / still) | Camera | On-screen text | VO / caption line | Music cue | SFX |
|---|---|---|---|---|---|---|---|---|---|
| 1 | 0.00 | 3.0 | bar 1 | Hero product, golden hour | slow push-in | — | "Ship without the guesswork." | pulse in | low whoosh into cut |
| 2 | 3.00 | 4.0 | bar 2 | Dashboard, real UI capture | static, zoom 1.0 → 1.08 | "Live metrics" | … | build | — |

Rules: 2–4 s per shot for product work (a hold under 1.5 s cannot be read); one idea per shot; vary the shot size (wide → medium → detail) so consecutive cuts differ; put the most visual moment on the music's climax; end card ≥ 2 s (a trailer: fade out over ~2–3 s, as in `cinematic-scenes/references/trailer-delivery.md`).

**Storyboard** = a contact sheet of the real frames, not drawings. Render (or capture) the middle frame of each shot and tile them for review before spending an hour on the full render:

```bash
# frames/ holds one PNG per shot, shot-01.png … shot-12.png  (on Windows use -i frames/shot-%02d.png instead of the glob)
ffmpeg -y -pattern_type glob -i 'frames/shot-*.png' \
  -vf "scale=480:-1,tile=4x3:padding=8:color=black" -frames:v 1 storyboard.png
```

Show the contact sheet and the shot table to the user and get an OK before the full render.

## 4. Cutting to the music

Map the music first, then place shots on it — never the reverse.

```bash
# BPM and beat times with librosa (pip install librosa)
python - <<'PY'
import librosa
y, sr = librosa.load("music.wav", sr=None, mono=True)
tempo, beats = librosa.beat.beat_track(y=y, sr=sr, units="time")
print("bpm", float(tempo))
print([round(float(b), 3) for b in beats[:32]])
PY
```

- A known BPM beats detection: bar length = `240 / BPM` s in 4/4 (60 BPM → 4 s). Prefer cuts on **bars** and accents on **beats**; mark the drops, the climax and the final hit by ear and write them into the shot table.
- **Snap every cut to the frame grid**: `cut = Math.round(t * fps) / fps`. A cut that falls between frames drifts by up to half a frame.
- Start by cutting exactly on the beat, then try 2–3 frames *early* (the picture leads the sound, which usually reads as tighter). Decide by watching the render, not by theory, and keep the value in the shot table header.
- The **audio clock is the master clock**; the visual time is computed from the frame index (`t = frame / fps`), never from wall-clock time. This is what makes a frame-by-frame render sync perfectly.
- If the music is the wrong length, change the cut, loop a bar, or edit the music at a bar boundary — never time-stretch beyond a few percent.
- Voice-over: duck the music under speech by 6–10 dB (sidechain or a volume envelope) and keep the final mix inside the loudness target in [render-and-encode.md](render-and-encode.md#4-loudness).

## 5. Captions and subtitles

- **Always ship captions** for any video with speech and for every social cut (most mobile viewing is muted). Music-only videos need on-screen text, not captions, but keep a transcript for the page.
- Author the cues once as SRT or WebVTT from the script; cues ≤ 2 lines, ≤ ~42 characters per line, 1–7 s, reading speed ≤ ~17 characters per second. Time them to the *frame-snapped* shot table, not by ear.
- **Web page**: ship a sidecar `.vtt` and a `<track kind="captions" srclang="en" label="English" src="demo.en.vtt" default>`; one file per language. Do not burn captions into the master you put on a page — keep them toggleable.
- **Social** (no sidecar support): burn in a second encode with libass, styled for the format:

```bash
ffmpeg -y -i master.mp4 \
  -vf "subtitles=demo.en.srt:force_style='FontName=Inter,FontSize=24,Bold=1,PrimaryColour=&HFFFFFF&,OutlineColour=&H000000&,BorderStyle=1,Outline=3,Shadow=0,Alignment=2,MarginV=180'" \
  -c:v libx264 -crf 18 -preset slow -pix_fmt yuv420p -c:a copy -movflags +faststart demo_burned.mp4
```

- 9:16 safe area: keep text inside the central ~80 % width and out of roughly the top 10 % and bottom 20 % where platform UI sits (`MarginV` above puts the line near the lower third). Check on a real phone preview.
- Word-synchronised captions for talking-head clips: use the word timestamps from the transcript in Step 2 and the caption templates in Step 5 of [video-repurpose](../../video-repurpose.md).
- Translate from the approved script, not from the audio; have a native reader check proper nouns.

## 6. Thumbnail and poster frame

- Choose by looking at frames, not by timestamp: export a candidate strip, pick one sharp frame with the product large, high contrast, ≤ 4–6 words of text.

```bash
# one candidate every 2 s, scaled, as a contact strip
ffmpeg -y -i demo_16x9.mp4 -vf "fps=1/2,scale=320:-1,tile=8x2" -frames:v 1 candidates.png
# the chosen frame at full size (pull a PNG from the master/frames for the best quality)
ffmpeg -y -ss 00:00:07.5 -i demo_16x9.mp4 -frames:v 1 -q:v 2 thumb.jpg
```

- **YouTube thumbnail**: 1280×720 (16:9), under 2 MB, JPG/PNG. **Open Graph / Twitter card**: 1200×630, ≤ ~300 KB. **Poster** for `<video poster>`: the first frame the viewer should see, same aspect as the video, WebP/AVIF + JPEG fallback. **Hero loop poster**: the same frame as the first frame of the loop, so there is no jump when it starts (and `@rune/ui` uses it as the LCP element — see `landing-patterns/references/web3d-performance.md`).
- Do not put the play button, a timestamp or platform UI into the artwork.

## 7. Music licensing (hard rules)

1. **Royalty-free or procedural only.** Allowed: (a) music you generated procedurally (Web Audio / `OfflineAudioContext`, a tracker, a generative script); (b) a track under a licence that explicitly allows commercial use in video — CC0, CC-BY (attribution required), or a paid/royalty-free licence whose terms you have read; (c) AI-generated music from a service whose terms grant commercial use of the output, on a plan that includes that right.
2. **Never** ship a commercial/streaming track "because it is only 30 seconds", and never use CC-BY-NC, "free for non-commercial", or unclear-source music in a product video.
3. **Keep the licence file with the project.** Put it in the repo next to the audio — `assets/music/LICENSE-music.txt` or `assets/music/credits.json` — with: title, creator, source URL, licence name and URL, date acquired, plan/order ID for paid or generated tracks, and the attribution line to show. The credits line goes in the video description and, when the licence requires it, the end card.
4. A licence is per track and per use: record whether it covers paid ads, client work and redistribution. When in doubt, ask the user.
5. Sound effects and voices follow the same rule (field recordings and TTS voices included).
6. Procedural/rendered music is the user's own work: still store the generator script and seed so the track can be reproduced.

```json
{
  "track": "assets/music/launch-theme.wav",
  "title": "Launch theme",
  "creator": "procedural (scripts/music/launch.js, seed 42)",
  "source": "generated in-repo",
  "licence": "project-owned",
  "acquired": "2026-12-09",
  "attribution": null
}
```

## 8. Review and delivery checklist

- [ ] Hook in the first 3 s; one message; CTA and end card ≥ 2 s
- [ ] Shot table complete, frame-snapped, approved by the user together with the contact sheet
- [ ] Cuts verified against the music at full speed; climax lands on the biggest picture
- [ ] Every claim and every UI frame shows something the product does today
- [ ] Captions (sidecar and/or burned), transcript, thumbnail, poster done; safe areas checked
- [ ] Music licence file committed with the project; credits in place
- [ ] Exports and loudness verified with the commands in [render-and-encode.md](render-and-encode.md)
