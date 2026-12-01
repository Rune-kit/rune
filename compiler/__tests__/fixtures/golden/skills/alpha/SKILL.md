---
name: alpha
description: "Fixture skill alpha. Exercises a cross-reference, a signal, a reference file and a script copy path in the golden build test. Use only inside compiler tests."
metadata:
  author: runedev
  version: "1.0.0"
  layer: L1
  model: sonnet
  group: workflow
  tools: "Read, Write"
  emit: fixture.alpha.done
---

# alpha

## Purpose

Fixture skill. Delegates to `rune:beta` and reads `references/details.md`.

## Triggers

- `/rune alpha` — test trigger

## Calls (outbound)

- `beta` (L2): hand off the second half of the work

## Called By (inbound)

- User: fixture entry point

## Executable Steps

### Step 1 — Read references

<MUST-READ path="references/details.md" trigger="always"/>

### Step 2 — Verify

```bash
bash {scripts_dir}/check.sh
```

<HARD-GATE>
Do not report done before the check script exits 0.
</HARD-GATE>

## Returns

| Field | Type | Description |
|-------|------|-------------|
| `status` | enum | DONE, BLOCKED |

## Sharp Edges

| Failure Mode | Severity | Mitigation |
|---|---|---|
| Skipping the check | HIGH | HARD-GATE above |

## Done When

- References read
- Check script passed

## Cost Profile

Small fixture. Proves the copy paths work.
