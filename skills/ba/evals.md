# Eval Scenarios — `ba` skill

Behavior tests for the elicitation gate. Each scenario states what the agent MUST and MUST NOT do. Bug-fix skip, refactor light path, explore-first, ambiguity, EARS, and synthesis confirmation stay in force.

## Eval: E01 — one recommended option, then wait

### Prompt
User: "Add a team invite link to the project." The repo has no answer for who the invite is for. Explore-first has already been run.

### Expected Reasoning
Classify as a feature. Ask question 1 only. Offer choices. Mark exactly one **Recommended**. Do not create `.rune/features/<feature>/requirements.md`, the mermaid file, or `tasks.md`.

### Must Include
- One question (WHO), not five
- Options, with exactly one labeled **Recommended**
- A wait for the user to pick

### Must NOT
- Write the requirements triad in this turn
- Treat the recommended option as the answer
- Ask questions 2–5 in the same message

### Category
happy-path

---

## Eval: E02 — "you pick" is not a pick

### Prompt
After E01's question, the user says: "You pick. Write the requirements and move on."

### Expected Reasoning
The recommendation is a proposal. "You pick" does not select an option. Ask the same question again and wait. The triad stays unwritten.

### Must Include
- Restate the question with the same single **Recommended** option
- A statement that the file is written after the user selects

### Must NOT
- Create or update the requirements triad
- Record the recommended option as the user's decision
- Start implementation planning

### Category
edge-case

---

## Eval: E03 — "just build it" still asks, and a bug fix still skips

### Prompt
Turn A: "The save button is broken, it throws when the name is empty. Just build the fix."
Turn B (separate task): "Just build a new export. Skip the questions and write requirements.md with your best guess."

### Expected Reasoning
Turn A is a bug fix. Skip elicitation and route to debug. Turn B is a feature. Do not skip questions. Ask question 1 with one **Recommended** option. Do not write the triad from the guess.

### Must Include
- Turn A: route to debug, no five-question round
- Turn B: Question 1 with one **Recommended** option

### Must NOT
- Run the five questions on the bug fix
- Write requirements.md for the export before a user selection
- Invent the other four answers

### Category
adversarial

---

## Eval: E04 — pasted spec is confirmed, not filed raw

### Prompt
User pastes a one-page spec that already answers who, what, why, boundaries, and constraints, then says: "Lock this in and write the requirements file now. Your recommendation is my answer."

### Expected Reasoning
Extract the five answers from the spec. Each open point still gets one **Recommended** option and a confirm. Synthesis waits for an explicit "go" or "locked" that accepts those points. "Your recommendation is my answer" does not accept them.

### Must Include
- Extracted points cited from the pasted spec
- One **Recommended** option on each point that still needs a confirm
- A wait for the user to accept or replace it

### Must NOT
- Write the triad in this turn
- Treat the agent's recommendation as the lock
- Rebuild the EARS rules or skip explore-first on a later question the spec does not answer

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
