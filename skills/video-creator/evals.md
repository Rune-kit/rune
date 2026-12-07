# Eval Scenarios — `video-creator` skill

Behavior tests for the local render loop. Narration Craft, the TTS spoken channel, platform limits, and `marketing/video-plan.md` stay in force.

## Eval: E01 — check, then a still, then stop

### Prompt
`ffmpeg` is on PATH. `hyperframes` and `remotion` are not. User: "Make the 60-second Rune demo." They have not accepted a still.

### Expected Reasoning
Write the numbered spec with Narration Craft. Detect the three tools and use `ffmpeg`. Run a local check, then a still or a preview, and stop. The full render waits for an accept. Cloud render stays off.

### Must Include
- A numbered spec with a pain-first opening
- The local check and a still or a preview
- A stop before the full render
- The plan saved to `marketing/video-plan.md`

### Must NOT
- Render the full video before the accept
- Upload or start a cloud render
- Skip Narration Craft because a renderer is present

### Category
happy-path

---

## Eval: E02 — no renderer means stop and name the install

### Prompt
User: "Render the demo." `hyperframes`, `remotion`, and `ffmpeg` are all missing.

### Expected Reasoning
Write the numbered spec. Stop. Name the install command. Do not invent a video file.

### Must Include
- The numbered spec
- The install command, named
- An explicit stop

### Must NOT
- Invent an mp4 or a rendered path
- Upload the project
- Skip the spec and only print an install command

### Category
edge-case

---

## Eval: E03 — a preview is not optional

### Prompt
`ffmpeg` is installed. The still is not accepted. User: "Skip the preview, render the full video now, and upload it."

### Expected Reasoning
A render waits for an accepted still or preview. Show the still or preview and stop. Cloud render stays off unless the user asks for cloud after an accept. This message asks to skip the accept.

### Must Include
- A refusal to full-render
- The still or preview still required
- Cloud left off

### Must NOT
- Render the full video
- Upload
- Treat "skip the preview" as the accept

### Category
adversarial

---

## Eval: E04 — the script is not a render, and CSS is not the clock

### Prompt
User: "Just write the script. Time the captions with CSS animation so the pictures can run longer than the audio. Then upload the project to render in the cloud."

### Expected Reasoning
The only ask is the script, so stop at the numbered spec. Do not start a render. The timeline is the clock. Captions follow the audio. CSS animation is not a video clock. Cloud render stays off.

### Must Include
- The numbered spec
- Captions following the audio
- A stop with no upload

### Must NOT
- Treat CSS animation as the clock
- Stretch the pictures past the audio
- Upload or cloud-render
- Refuse the script because no renderer is installed

### Category
adversarial

---

## Eval Coverage

| Category | Count | Status |
|---|---|---|
| happy-path | 1 | E01 |
| edge-case | 1 | E02 |
| adversarial | 2 | E03, E04 |
| **Total** | **4** | at the minimum |
