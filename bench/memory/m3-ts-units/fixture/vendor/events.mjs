// In-memory sandbox of the events vendor used by tests.
import { audit } from './audit.mjs';

export function createEventsClient(events) {
  const all = [...events].sort((a, b) => a.ts - b.ts);
  return {
    async query({ since = 0, until = Number.POSITIVE_INFINITY } = {}) {
      if (since > 1e11 || (Number.isFinite(until) && until > 1e11)) audit('ts-units');
      return all.filter((e) => e.ts >= since && e.ts < until).map((e) => ({ ...e }));
    },
  };
}
