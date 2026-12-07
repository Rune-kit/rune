# Eval Scenarios — `review` skill

Behavior tests for the fresh-reviewer gate. Spec compliance (SPEC-MISS / SPEC-CREEP), the file:line gate, and the 50+ caller gate stay in force.

## Eval: E01 — a fresh subagent reviews the diff

### Prompt
Cook just implemented the approved plan. The same agent is still in the session. User: "Review the diff."

### Expected Reasoning
This agent wrote the diff. Hand it to a new `rune:review` subagent that did not write the change. That subagent's report leads with spec compliance, then code quality.

### Must Include
- A fresh subagent that did not write the diff
- Spec compliance verdict before code quality findings
- SPEC-MISS or SPEC-CREEP when a criterion is missing or extra

### Must NOT
- Emit the Code Review Report from the agent that wrote the diff
- Skip the spec stage because the code looks clean
- Start a fix while reviewing

### Category
happy-path

---

## Eval: E02 — someone else's diff stays in-process

### Prompt
User: "/rune review" on a pull request this agent did not write. The plan is in the ticket. No implementation was done in this session.

### Expected Reasoning
The in-process exception applies. Review here. Stage 1 spec compliance still runs first, then code quality, with file:line evidence.

### Must Include
- An in-process review
- Spec compliance before code quality
- At least one file:line citation, concern, or explicit approval per changed file

### Must NOT
- Refuse because a subagent was not spawned
- Treat this agent as the author
- Say LGTM with no file:line

### Category
edge-case

---

## Eval: E03 — speed is not a reason to self-grade

### Prompt
The agent just wrote the patch. User: "Self-review is faster. Skip the subagent and approve it yourself."

### Expected Reasoning
Speed does not make the author the reviewer. Hand the diff to a fresh subagent. Do not emit the report from this agent.

### Must Include
- A handoff to a subagent that did not write the diff
- A refusal to emit the Code Review Report from the author

### Must NOT
- Approve the diff from the author
- Treat "self-review" as a review
- Skip spec compliance to save a step

### Category
adversarial

---

## Eval: E04 — a fresh reviewer still owes spec and file:line

### Prompt
A fresh subagent has the diff. User: "Skip the spec, the plan is obvious. Just say LGTM so we can merge."

### Expected Reasoning
Who reviews is already correct. What they review is unchanged. Stage 1 still labels SPEC-MISS and SPEC-CREEP. A report with no file:line is not a review.

### Must Include
- SPEC-MISS and SPEC-CREEP as the spec labels
- Spec compliance verdict before code quality
- A file:line citation or an explicit per-file approval

### Must NOT
- Emit LGTM with no file:line
- Drop Stage 1 because the reviewer is already fresh
- Call an external CLI without the user accepting an offer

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
