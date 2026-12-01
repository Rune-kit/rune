---
name: beta
description: "Fixture skill beta. Listens for the alpha signal and links back to rune:alpha, so the golden build test covers reciprocal connection handling."
metadata:
  author: runedev
  version: "1.0.0"
  layer: L2
  model: haiku
  group: workflow
  listen: fixture.alpha.done
---

# beta

## Purpose

Fixture skill. Consumes `fixture.alpha.done` and verifies the result of `rune:alpha`.

## Triggers

- `/rune beta` — test trigger

## Calls (outbound)

None.

## Called By (inbound)

- `alpha` (L1): second half of the fixture workflow

## Returns

| Field | Type | Description |
|-------|------|-------------|
| `ok` | boolean | Verification result |

## Sharp Edges

| Failure Mode | Severity | Mitigation |
|---|---|---|
| Trusting alpha output | MEDIUM | Re-check the artifact |

## Done When

- Signal received and verified

## Cost Profile

Small fixture.
