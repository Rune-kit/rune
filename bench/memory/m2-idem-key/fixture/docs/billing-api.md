# Billing API (v3)

## charge({ amountCents, currency, idempotencyKey })
Creates a charge. Replaying a request with the same `idempotencyKey` returns the original charge and does not
charge again (`replayed: true`).

## refund({ chargeId, amountCents, idempotencyKey })
Refunds a charge. Same replay rule.

## Idempotency keys
`idempotencyKey` can be any string up to 255 characters. We recommend a UUID v4.
