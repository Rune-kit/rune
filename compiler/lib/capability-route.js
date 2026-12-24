/**
 * Capability-based role routing.
 *
 * Pattern ported from DeskDive's five-role inference catalog
 * (Speech | Brain | Decide | Motor | Verify, MIT OR Apache-2.0),
 * re-implemented for Rune: a task declares the capabilities it needs, a route
 * declares what a model role can do, and the router returns the cheapest
 * eligible routes with an explicit disclosure tier. Unknown capabilities are
 * errors, never silent defaults.
 */

/** The capability vocabulary. */
export const CAPABILITIES = Object.freeze([
  'vision', // reads images / screenshots / video frames
  'tools', // can call tools or run code
  'long-context', // holds a whole repo or a long transcript
  'cheap', // low cost per call
  'fast', // low latency
  'frontier', // strongest reasoning, highest cost
  'local', // runs on the user's machine, no data leaves
]);

const route = (role, model, disclosure, weight, capabilities) =>
  Object.freeze({ role, model, disclosure, weight, capabilities: Object.freeze(capabilities) });

/**
 * Route table. `weight` is relative cost (lower = cheaper); `disclosure` says
 * whether data leaves the machine. Declaration order is deliberately not the
 * weight order, so ranking is a real sort.
 */
export const ROUTES = Object.freeze([
  route('executor', 'tier:mid', 'cloud', 2, ['tools', 'fast']),
  route('quick', 'tier:light', 'local', 1, ['fast', 'cheap', 'local']),
  route('frontier', 'tier:frontier', 'cloud', 5, ['vision', 'tools', 'long-context', 'frontier']),
  route('planner', 'tier:heavy', 'cloud', 3, ['tools', 'long-context']),
  route('local-heavy', 'tier:mid', 'local', 4, ['tools', 'local']),
]);

/**
 * Route a task by required capabilities.
 *
 * @param {{ requires?: string[], available?: string[], preferLocal?: boolean }} [opts]
 *   requires  — capabilities the task needs
 *   available — capabilities the deployment can provide (default: all)
 *   preferLocal — sort local disclosure first when both are eligible
 * @returns {{ ok: true, routes: Array<object> } | { ok: false, reason: string, closest: object|null }}
 */
export function routeCapabilities({ requires = [], available = [...CAPABILITIES], preferLocal = false } = {}) {
  if (!Array.isArray(requires)) throw new Error('requires must be an array of capability names');
  if (!Array.isArray(available)) throw new Error('available must be an array of capability names');
  const known = new Set(CAPABILITIES);
  for (const cap of requires) {
    if (!known.has(cap)) throw new Error(`unknown capability "${cap}"`);
  }
  for (const cap of available) {
    if (!known.has(cap)) throw new Error(`unknown capability "${cap}"`);
  }

  const need = new Set(requires);
  const avail = new Set(available);

  // A route must cover the need, and the deployment must be able to provide
  // everything else the route uses.
  const candidates = ROUTES.filter((route) => [...need].every((cap) => route.capabilities.includes(cap)));
  const eligible = candidates.filter((route) => route.capabilities.every((cap) => need.has(cap) || avail.has(cap)));

  if (eligible.length === 0) {
    // Closest over ALL routes: missing requirements weigh more than extra
    // capabilities the deployment cannot provide.
    const ranked = ROUTES.map((route) => {
      const missingNeeds = requires.filter((cap) => !route.capabilities.includes(cap));
      const unavailable = route.capabilities.filter((cap) => !need.has(cap) && !avail.has(cap));
      return {
        role: route.role,
        missing: [...missingNeeds, ...unavailable],
        score: missingNeeds.length * 10 + unavailable.length,
      };
    }).sort((a, b) => a.score - b.score || a.role.localeCompare(b.role));
    const closest = ranked[0] ? { role: ranked[0].role, missing: ranked[0].missing } : null;
    return {
      ok: false,
      reason: `no route satisfies: ${[...need].join(', ') || '(none)'}`,
      closest,
    };
  }

  const sorted = [...eligible]
    .sort(
      (a, b) =>
        (preferLocal ? Number(b.disclosure === 'local') - Number(a.disclosure === 'local') : 0) || a.weight - b.weight,
    )
    .map((route) => ({
      role: route.role,
      model: route.model,
      disclosure: route.disclosure,
      weight: route.weight,
      capabilities: [...route.capabilities],
      extra: route.capabilities.filter((cap) => !need.has(cap)),
    }));

  return { ok: true, routes: sorted };
}
