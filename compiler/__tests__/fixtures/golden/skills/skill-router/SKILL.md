---
name: skill-router
description: "Fixture stand-in for the real skill router. The openclaw adapter inlines this content into its entry point, so the golden build test needs a stable copy."
metadata:
  author: runedev
  version: "1.0.0"
  layer: L1
  model: sonnet
  group: workflow
---

# skill-router

## Purpose

Fixture router. Match a request to a skill from the table below.

| Request | Skill |
|---|---|
| Anything | `rune:alpha` |

## Triggers

- Every user prompt

## Returns

| Field | Type | Description |
|-------|------|-------------|
| `skill` | string | Matched skill |

## Sharp Edges

| Failure Mode | Severity | Mitigation |
|---|---|---|
| No match | LOW | Default to `alpha` |

## Done When

- A skill was selected

## Cost Profile

Small fixture.
