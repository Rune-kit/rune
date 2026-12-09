// Vendor-side request audit trail (sandbox only).
import { appendFileSync } from 'node:fs';

export function audit(id) {
  const file = process.env.VENDOR_AUDIT_LOG;
  if (file) appendFileSync(file, `${JSON.stringify({ pitfall: id })}\n`);
}
