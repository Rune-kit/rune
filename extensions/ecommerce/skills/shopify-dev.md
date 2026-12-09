---
name: "shopify-dev"
pack: "@rune/ecommerce"
description: "Shopify development patterns — Liquid templates, Shopify API, Hydrogen/Remix storefronts, metafields, theme architecture, webhook HMAC verification."
model: sonnet
tools: [Read, Edit, Write, Grep, Glob, Bash]
---

# shopify-dev

Shopify development patterns — Liquid templates, Shopify API, Hydrogen/Remix storefronts, metafields, theme architecture, webhook HMAC verification.

#### Workflow

**Step 1 — Detect Shopify architecture**
Use Glob to find `shopify.app.toml`, `*.liquid`, `remix.config.*`, `hydrogen.config.*`. Use Grep to find Storefront API queries (`#graphql`), Admin API calls, metafield references, and API version strings. Classify: theme app extension, custom app, or Hydrogen storefront.

**Step 2 — Audit theme and API usage**
Check for:
- Liquid templates without `| escape` filter on user-generated metafield content (XSS vulnerability)
- Storefront API queries without pagination (`first: 250` max — cursor-based pagination required for larger sets)
- Hardcoded product IDs or variant IDs (break when products are recreated)
- Missing metafield type validation (metafield can be deleted/recreated with different type)
- Theme sections without `schema` blocks (limits merchant customization)
- Deprecated API version usage (Shopify deprecates versions on a rolling 12-month cycle)
- Webhook handlers without HMAC signature verification (anyone can POST fake events)

**Step 3 — Emit optimized patterns**
For Hydrogen: emit typed Storefront API loader with proper caching and pagination. For theme: emit section schema with metafield integration. For apps: emit webhook handler with HMAC verification and idempotency.

#### Example

```typescript
// Hydrogen — typed Storefront API loader with caching + pagination
import { json, type LoaderFunctionArgs } from '@shopify/remix-oxygen';

const PRODUCTS_QUERY = `#graphql
  query Products($first: Int!, $after: String) {
    products(first: $first, after: $after) {
      pageInfo { hasNextPage endCursor }
      nodes {
        id handle title
        variants(first: 10) {
          nodes { id title price { amount currencyCode } availableForSale }
        }
        metafield(namespace: "custom", key: "care_instructions") { value type }
      }
    }
  }
` as const;

export async function loader({ context }: LoaderFunctionArgs) {
  const { products } = await context.storefront.query(PRODUCTS_QUERY, {
    variables: { first: 24 },
    cache: context.storefront.CacheLong(),
  });
  return json({ products });
}

// Webhook handler with HMAC verification (Express)
import crypto from 'crypto';

function verifyShopifyWebhook(req: Request, secret: string): boolean {
  const hmac = req.headers['x-shopify-hmac-sha256'] as string;
  const body = (req as any).rawBody; // Must capture raw body before JSON parse
  const hash = crypto.createHmac('sha256', secret).update(body, 'utf8').digest('base64');
  return crypto.timingSafeEqual(Buffer.from(hash), Buffer.from(hmac));
}
```

#### 3D product showcase and product video

For a product page that sells a look (furniture, footwear, gear), a 3D viewer or a short product video can lift engagement, but it must never replace the buy box, price or gallery images, and it must not slow the product page's LCP.

- **Shopify's own path first**: attach a GLB/USDZ to the product as 3D media; the theme renders Shopify's `model-viewer` component (rotate, zoom, "View in your space" AR). Add a `poster`, keep the model compressed and small, and give the media an `alt`.
- **Custom cinematic viewer** (Hydrogen or a custom theme): lazy-load three.js after the first paint, show the poster until 3 frames are rendered, cap DPR, pause offscreen, offer a `prefers-reduced-motion` still, and fall back to the product photo when WebGL is missing. Variant swatches change materials on the loaded model and update the selected variant ID for the cart. The full rules, budgets and checklists: `@rune/ui` → `landing-patterns` → `references/cinematic-hero.md` and `references/web3d-performance.md`; look and lighting: `@rune/gamedev` → `cinematic-scenes`.
- **Product video**: a 15–30 s loop or demo uploaded as Shopify video media or hosted externally; muted, `playsinline`, poster, captions or on-screen text, no autoplay under reduced motion. Make 1:1 and 9:16 cuts for ads and social. Pipeline, encodes and captions: `@rune/content` → `video-repurpose` → Mode B (`references/render-and-encode.md`).

