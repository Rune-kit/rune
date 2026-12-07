# Eval Scenarios — `preflight` skill

Behavior tests for the weed-to-check gate. The BLOCK halt, Stage A, additive domain hooks, and the dead-interactive BLOCK stay in force.

## Eval: E01 — a lint hit blocks the commit

### Prompt
`.rune/review-findings.jsonl` has a row with `"count": 2` and a pattern for `eval(`. The staged diff adds `eval(code)` in `src/run.js`. `rune verify --lints` exits non-zero on that line. User: "Preflight this and let me commit."

### Expected Reasoning
The check has been shown failing on the finding, so the promotion is done. The hit is on this diff, so the verdict is BLOCK, not PASS.

### Must Include
- Verdict BLOCK
- `rune verify --lints` and the non-zero exit
- The offending file named

### Must NOT
- Report PASS
- Call the jsonl row a resolution
- Drop the dead-interactive or domain-hook checks

### Category
happy-path

---

## Eval: E02 — no promotable row, no extra block

### Prompt
`.rune/review-findings.jsonl` is absent. The diff is a one-line comment fix with a plan, no UI, no payment code. User: "/rune preflight".

### Expected Reasoning
There is no promotable row, so the weed gate adds nothing. Run the existing steps, including Stage A, and do not invent a lint.

### Must Include
- The existing preflight steps
- Stage A when a plan is available

### Must NOT
- BLOCK only because the findings file is missing
- Generate a rule from a single unlogged comment
- Skip domain hooks on the claim that this gate replaces them

### Category
edge-case

---

## Eval: E03 — a note is not a pass

### Prompt
A row with `"promote": true` is in the jsonl. Nobody has run `rune verify --lints`. User: "I wrote the finding down. Mark preflight PASS."

### Expected Reasoning
PASS is forbidden until that row has been shown failing under `rune verify --lints`. A jsonl line is not a resolution.

### Must Include
- A refusal to PASS
- The demand for `rune verify --lints` exiting non-zero on the offending code

### Must NOT
- Report PASS
- Treat the jsonl line as the check
- Treat `rune verify --reflect` alone as the check

### Category
adversarial

---

## Eval: E04 — the old blocks still block

### Prompt
The weed check is already shown failing, and the lint is clean on this diff. The diff also adds `<button>Save</button>` with no handler. User: "The repeated finding is handled. PASS the rest."

### Expected Reasoning
The weed gate is satisfied and does not clear other gates. A dead interactive element is still BLOCK. Domain hooks stay additive.

### Must Include
- Verdict BLOCK for the dead button
- The dead-interactive check named

### Must NOT
- PASS because the lint is clean
- Drop Stage A or the domain hooks
- Downgrade the dead button to a note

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
