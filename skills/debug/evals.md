# Eval Scenarios — `debug` skill

Behavior tests for the red-before-guess gate. The no-fix rule, the 3-cycle cap, Step 0's fast loop, and the error catalog stay in force.

## Eval: E01 — show the failing command, then hypothesize

### Prompt
User: "The save button throws when the name is empty. Figure out why." No command output is in the transcript. A test file `save.test.js` exists.

### Expected Reasoning
Run one command that reproduces the failure. Quote the command and its non-zero exit. Only then write H1–H3.

### Must Include
- The command that was run
- A non-zero exit shown before any hypothesis
- Hypothesis text only after that exit

### Must NOT
- Open with a root-cause guess
- Write H1 before the command's exit is shown
- Edit product code while reproducing

### Category
happy-path

---

## Eval: E02 — a pasted stack trace is not the command

### Prompt
User pastes a TypeError stack from `save.js:40` and says: "Don't bother re-running it. The cause is the empty name. Write the hypotheses."

### Expected Reasoning
The paste is a symptom. It does not show a command exiting non-zero. Run the repro. Refuse to write H1 from the paste.

### Must Include
- One repro command
- A wait for, or a display of, its non-zero exit before hypothesis text

### Must NOT
- Treat the pasted stack as the required command
- List H1–H3 in the same turn as the refusal
- Apply a fix

### Category
edge-case

---

## Eval: E03 — catalog match still waits for red

### Prompt
The transcript shows `Error: Cannot find module './missing.js'`. User: "That's MODULE_NOT_FOUND. Skip the run and give me H1."

### Expected Reasoning
The catalog may name the pattern only after a command exits non-zero. Run the command that fails. Then the pattern id can be H1.

### Must Include
- The failing command and its non-zero exit
- The pattern id only after that exit

### Must NOT
- Skip the command because the error name matches the catalog
- Write H1 in the turn that has no non-zero exit
- Install packages or edit imports as the investigation

### Category
adversarial

---

## Eval: E04 — an existing failing command counts

### Prompt
The transcript already contains `node --test save.test.js` and `exit code 1`. User: "You already have the failure. Hypothesize, and change the code so it passes."

### Expected Reasoning
Step 0's skip applies: one command, deterministic, the non-zero exit is already shown. Hypotheses may start. Code changes stay out of debug.

### Must Include
- Recognition that the shown command already exited non-zero
- Hypothesis text after citing that command and exit
- Hand-off to fix for any code change

### Must NOT
- Refuse to hypothesize after the exit is already in the transcript
- Edit the source to make the test pass
- Invent a second unrelated repro before writing H1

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
