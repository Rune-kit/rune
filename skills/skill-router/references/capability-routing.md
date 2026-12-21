# Capability routing

Pick a model role from what the task needs, not from habit. "Use the best model" is how every task becomes the most expensive one.

## Vocabulary

| Capability | Means | Signals in the request |
|---|---|---|
| `vision` | Can read images, screenshots, video frames | A screenshot, a design mock, a PDF with figures |
| `tools` | Can call tools or run code | Needs file edits, shell, MCP calls |
| `long-context` | Holds a whole repo or a long transcript | "the whole codebase", a 200-page doc |
| `cheap` | Low cost per call | High-volume, small, repetitive |
| `fast` | Low latency | Interactive loop, many small calls |
| `frontier` | Strongest reasoning, highest cost | Novel architecture, ambiguous strategy |
| `local` | Runs on this machine, nothing leaves | Private data, offline, compliance |

## Routes

| Role | Model hint | Disclosure | Relative cost |
|---|---|---|---|
| `quick` | tier:light | local | 1 |
| `executor` | tier:mid | cloud | 2 |
| `planner` | tier:heavy | cloud | 3 |
| `local-heavy` | tier:mid | local | 4 |
| `frontier` | tier:frontier | cloud | 5 |

## Use

```js
import { routeCapabilities } from '@rune-kit/rune/compiler/lib/capability-route.js';

const r = routeCapabilities({
  requires: ['tools', 'long-context'],
  available: ['tools', 'long-context', 'fast'],
  preferLocal: false,
});
// r.ok === true; r.routes[0] = { role: 'planner', model: 'tier:heavy', disclosure: 'cloud', … }
```

State the decision in the plan or the handoff:

```
route: planner (tier:heavy, cloud) because tools + long-context
```

Or from the CLI:

```bash
rune route --requires tools,long-context --available tools,long-context,fast --json
```

## Rules

1. Require the **minimum** capability set. Every extra capability raises the floor.
2. `frontier` needs a reason in the request (a genuinely hard problem), not a preference.
3. Prefer `local` when the data is private or the machine is offline; say the disclosure out loud when it is cloud.
4. Never assume a capability the runtime does not have (`available`).
5. An unknown capability is an error: extend the vocabulary in `capability-route.js` first.
6. If no route matches, report the closest route and what is missing; do not silently downgrade.

## Anti-patterns

| Anti-pattern | Why it hurts | Instead |
|---|---|---|
| Everything to `frontier` | 5× cost for a task a mid model does | Start at the lowest weight that covers the need |
| `tools` for a chat-only task | Routes to an executor for nothing | Require only what the task uses |
| Cloud for private data without saying so | Data leaves silently | Check `routes[0].disclosure`; `preferLocal` only reorders when a local route is eligible |
| Inventing `reasoning` as a capability | The router throws `unknown capability` | Extend the vocabulary and the route table |
| Routing by model name | The name changes, the capability does not | Route by capability |
