---
name: "@rune/ecommerce"
description: E-commerce patterns. Use when implementing Shopify stores, payments, subscriptions, carts, inventory, order lifecycles, or tax compliance.
metadata:
  author: runedev
  version: "0.3.1"
  layer: L4
  price: "$12"
  target: E-commerce developers
  format: split
---

# @rune/ecommerce

## Purpose

E-commerce codebases fail at the seams between systems: payment intents that succeed but order records that don't get created, inventory counts that go negative during flash sales, subscription proration that charges the wrong amount mid-cycle, tax calculations that use cart-time rates instead of checkout-time rates, carts that lose items when users sign in, and webhook handlers that process the same event twice. This pack addresses the full order lifecycle — storefront to payment to fulfillment — with patterns that handle the race conditions, state machines, and distributed system problems that every commerce platform eventually hits.

## Triggers

- Auto-trigger: when `shopify.app.toml`, `*.liquid`, `cart`, `checkout`, `stripe` in payment context, `inventory` schema detected
- `/rune shopify-dev` — audit Shopify theme or app architecture; also 3D product showcase and product video (cross-links to `@rune/ui` and `@rune/content`)
- Auto-trigger (rich product media): when the task says 3D product viewer, product showcase, 360 view, AR view, product video, product demo video, or `model-viewer` / `<model-viewer>`, `.glb`, `.usdz` appear in a storefront
- `/rune payment-integration` — set up or audit payment flows
- `/rune subscription-billing` — set up or audit recurring billing
- `/rune cart-system` — build or audit cart architecture
- `/rune inventory-mgmt` — audit inventory tracking and stock management
- `/rune order-management` — audit order lifecycle and fulfillment
- `/rune tax-compliance` — set up or audit tax calculation
- Called by `cook` (L1) when e-commerce project detected
- Called by `launch` (L1) when preparing storefront for production

## Skills Included

| Skill | Model | Description |
|-------|-------|-------------|
| [shopify-dev](skills/shopify-dev.md) | sonnet | Shopify theme, Hydrogen, app architecture — Liquid templates, Storefront API, metafields, webhook HMAC verification. |
| [payment-integration](skills/payment-integration.md) | sonnet | Stripe, 3DS, webhooks, fraud detection, multi-currency, Vietnamese gateways (SePay, VNPay, MoMo). |
| [subscription-billing](skills/subscription-billing.md) | sonnet | Trials, proration, dunning, plan changes mid-cycle, usage-based billing, cancellation flows. |
| [cart-system](skills/cart-system.md) | sonnet | Persistent carts, guest-to-auth merge, server-authoritative totals, coupon engine. |
| [inventory-mgmt](skills/inventory-mgmt.md) | sonnet | Atomic stock with optimistic locking, reservations, low-stock alerts, backorder handling. |
| [order-management](skills/order-management.md) | sonnet | State machine, fulfillment, refund/return flows, reconciliation, webhook fan-out. |
| [tax-compliance](skills/tax-compliance.md) | sonnet | Tax APIs, EU VAT reverse charge, digital goods tax, audit trail per order line item. |

## Common Workflows

| Workflow | Skills Involved | Description |
|----------|----------------|-------------|
| Full checkout | cart-system → tax-compliance → payment-integration → order-management | Complete purchase from cart to confirmation |
| Flash sale | inventory-mgmt → cart-system → payment-integration | High-concurrency stock control |
| Subscription signup | cart-system → payment-integration → subscription-billing | Free trial with payment method upfront |
| Plan upgrade | subscription-billing → payment-integration → tax-compliance | Mid-cycle upgrade with proration invoice |
| Order cancellation | order-management → inventory-mgmt → payment-integration | Cancel + release stock + issue refund |
| New market launch | tax-compliance → payment-integration (multi-currency) → shopify-dev | Localization, VAT, FX pricing |
| Fraud review | payment-integration (fraud patterns) → order-management | Risk scoring before order fulfilment |
| Product catalog | shopify-dev → inventory-mgmt | Variant structure + stock sync |
| Rich product media | shopify-dev (3D showcase, product video) → `@rune/ui` landing-patterns 3D references → `@rune/content` video-repurpose Mode B | 3D viewer or product video on the PDP |

## Tech Stack Support

| Platform | Framework | Payment | Notes |
|----------|-----------|---------|-------|
| Shopify | Hydrogen 2.x (Remix) | Shopify Payments | Storefront + Admin API |
| Custom | Next.js 16 / SvelteKit | Stripe | Most flexible |
| Headless | Any frontend | Stripe / PayPal | API-first commerce |
| Medusa.js | Next.js | Stripe / PayPal | Open-source alternative |
| Saleor | React / Next.js | Stripe / Braintree | GraphQL-first |

## Connections

```
Calls → sentinel (L2): PCI compliance audit on payment code, webhook security
Calls → db (L2): schema design for orders, inventory, carts, subscriptions
Calls → perf (L2): audit checkout page load, cart update latency
Calls → @rune/ui (L4): cinematic 3D hero / product viewer rules, budgets and fallbacks (landing-patterns references)
Calls → @rune/content (L4): product videos, 1:1 and 9:16 ad cuts, captions (video-repurpose Mode B)
Calls → @rune/gamedev (L4): cinematic-scenes for the product's lighting and look
Calls → verification (L3): run payment flow integration tests
Called By ← cook (L1): when e-commerce project detected
Called By ← launch (L1): pre-launch checkout verification
Called By ← review (L2): when payment or cart code under review
Called By ← ba (L2): requirements elicitation for e-commerce features
```

## Constraints

1. MUST use an idempotency key derived from `cartId-v${version}` for Payment Intents — a retried intent without one double-charges.
2. MUST verify webhook signatures against the raw request bytes — parsed JSON breaks verification.
3. MUST prevent negative stock — optimistic locking with a version field; serializable isolation for high-contention items.
4. MUST wrap payment and order creation in a transaction and reconcile payment intents to orders — money taken with no order record is HIGH.
5. MUST store webhook `event.id` and skip duplicates — the same webhook processed twice creates duplicate orders.
6. MUST merge guest and server carts on login.
7. MUST explicitly set `proration_behavior` on mid-cycle subscription changes.
8. MUST require a payment method at trial signup.
9. MUST recalculate tax at payment creation time using the shipping address.
10. MUST escape user-generated metafield values in Liquid templates (`| escape`) — XSS.
11. MUST release stock reservations on cancellation and expire abandoned reservations (default TTL 15 minutes).
12. MUST apply fraud scoring before confirmation and hold high-risk orders for manual review.
13. MUST cache FX rates max 15 minutes and always charge in the store base currency.
14. MUST keep price, variant selector and buy button as HTML and fully usable when a 3D viewer or product video fails, is blocked or is turned off — rich media MUST NOT gate purchase.
15. MUST lazy-load any three.js viewer after first paint with a poster and a `prefers-reduced-motion` still; prefer Shopify 3D media / `model-viewer` before a custom scene (`@rune/ui` rules).

## Sharp Edges

| Failure Mode | Severity | Mitigation |
|---|---|---|
| Double charge from retried Payment Intent without idempotency key | CRITICAL | Derive idempotencyKey from `cartId-v${version}`, not timestamp; check for existing succeeded intent |
| Webhook signature fails because `req.body` is parsed JSON instead of raw bytes | CRITICAL | Use `express.raw({ type: 'application/json' })` for webhook route; verify with `req.body` as Buffer |
| Overselling during flash sale (stock goes negative) | CRITICAL | Use optimistic locking with version field; serializable isolation for high-contention items |
| Payment succeeded but order creation fails (money taken, no order record) | HIGH | Wrap in transaction; run reconciliation job matching payment intents to orders every hour |
| Same webhook processed twice creates duplicate orders | HIGH | Store `event.id` in database; check before processing; wrap in transaction |
| Guest cart items lost on login (separate cart created for auth user) | HIGH | Implement cart merge in auth callback; prefer server cart state over local |
| Subscription proration charges wrong amount on mid-cycle plan change | HIGH | Explicitly set `proration_behavior`; preview proration with `stripe.invoices.retrieveUpcoming` |
| Trial-to-paid conversion fails silently (no payment method on file) | HIGH | Require payment method at trial signup; set `missing_payment_method: 'cancel'` in trial settings |
| Tax calculated at cart time but rate changed by checkout (wrong amount charged) | MEDIUM | Recalculate tax at payment creation time using shipping address, not cart-add time |
| Liquid template outputs unescaped metafield content (XSS in Shopify theme) | HIGH | Always use `| escape` filter on user-generated metafield values |
| Cancelled order stock not returned to inventory | MEDIUM | Use order state machine with side effects — cancellation always triggers `releaseOrderReservations` |
| Reservation never expires for abandoned checkout (stock locked forever) | MEDIUM | Run reservation expiry job every 5 minutes; default reservation TTL = 15 minutes |
| Stolen card fraud passes payment but triggers chargeback later | HIGH | Apply fraud scoring before confirmation; hold high-risk orders for manual review |
| FX rate stale on multi-currency display — user sees wrong price | MEDIUM | Cache FX rates max 15 minutes; show rate timestamp to user; always charge in store base currency |
| 3D product viewer or autoplaying video slows the product page and hurts LCP / mobile conversion | HIGH | Poster as LCP element, lazy chunk, compressed GLB within budget, no autoplay under reduced motion; measure LCP/INP with the viewer on and off (`@rune/ui` web3d-performance) |
| Variant swatch changes the 3D model but not the selected variant ID — customer buys the wrong item | HIGH | One source of truth for the selected variant; the viewer reads it and the cart line uses it |

## Done When

- Checkout flow completes end-to-end: cart → tax → payment → order confirmation
- Subscription lifecycle handles trial → active → past_due → cancelled with proper dunning
- Inventory accurately tracks stock with no overselling under concurrent load
- Order state machine enforces valid transitions with side effects (stock release, refunds, notifications)
- Webhooks are idempotent, signature-verified, and handle all payment/subscription lifecycle events
- Tax calculated at checkout with audit trail stored per order line item
- Guest-to-authenticated cart merge works without data loss
- All prices, discounts, and coupons validated server-side
- Reconciliation job catches payment/order mismatches
- Fraud scoring applied to all orders; high-risk orders flagged for review
- Multi-currency display works with cached FX rates; charges always in base currency
- Rich product media (when requested): 3D viewer / product video optional, lazy, with poster, reduced-motion still and no-WebGL fallback; variant swatches drive the real variant ID; purchase never depends on the media
- Structured report emitted for each skill invoked

## Cost Profile

~14,000–26,000 tokens per full pack run (all 7 skills). Individual skill: ~2,000–4,000 tokens. The 3D showcase / product video section of `shopify-dev` is ~600 tokens and links out; the referenced `@rune/ui` and `@rune/content` files are read only when that work is requested. Sonnet default. Use haiku for detection scans; escalate to sonnet for payment flow, subscription lifecycle, and order state machine generation.
