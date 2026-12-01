---
name: "@rune/fixture-pack"
description: "Golden-build fixture pack — exercises the split-pack path (PACK.md index + per-skill files) so the compile pipeline is locked down end to end."
metadata:
  author: runedev
  version: "1.0.0"
  layer: L4
  format: split
  skills:
    - name: demo-one
      file: skills/demo-one.md
      model: sonnet
      description: "First split-pack skill."
---

# @rune/fixture-pack

## Purpose

Fixture pack. One split skill is enough to exercise index generation, per-skill
emission and reference rewriting.

## Triggers

- `/rune demo-one` — fixture trigger

## Connections

```
Calls → alpha (L1): fixture hand-off
Called By ← cook (L1): fixture invocation
```

## Returns

| Field | Type | Description |
|-------|------|-------------|
| `status` | enum | DONE |

## Sharp Edges

| Failure Mode | Severity | Mitigation |
|---|---|---|
| Fixture drift | LOW | Regenerate goldens intentionally |

## Done When

- Split files emitted

## Cost Profile

Small fixture.
