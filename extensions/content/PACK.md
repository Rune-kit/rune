---
name: "@rune/content"
description: Content platform patterns. Use when building blogs, CMS integrations, MDX authoring, i18n, SEO, video repurposing, or content scoring.
metadata:
  author: runedev
  version: "0.4.0"
  layer: L4
  price: "$9"
  target: Content creators
  format: split
---

# @rune/content

## Purpose

Content-driven sites break in ways that don't show up until production: blog pages that return 404 after a CMS slug change, MDX files that crash the build when a custom component is missing, translations that show raw keys because the fallback chain is misconfigured, and pages that rank poorly because structured data is malformed or canonical URLs point to the wrong locale. This pack covers the full content stack — authoring, management, localization, discovery, performance, and analytics — with patterns that keep content sites correct, fast, and findable.

## Triggers

- Auto-trigger: when `contentlayer`, `@sanity`, `contentful`, `strapi`, `mdx`, `next-intl`, `i18next`, `*.mdx` detected
- `/rune blog-patterns` — build or audit blog architecture
- `/rune cms-integration` — set up or audit headless CMS
- `/rune mdx-authoring` — configure MDX pipeline with custom components
- `/rune i18n` — implement or audit internationalization
- `/rune seo-patterns` — audit SEO, structured data, and meta tags
- `/rune video-repurpose` — build long-to-short video repurposing pipeline, or (Mode B) a trailer / product-demo / feature video: script, shot list, cut to music, headless render, ffmpeg exports, captions, thumbnail
- Auto-trigger (video production): when the task says trailer, promo video, product video, demo video, feature video, launch video, video render, headless render, ffmpeg export, storyboard, shot list, cut to the beat, captions or subtitles for a video, thumbnail or poster frame, Reels/Shorts/TikTok export
- `/rune content-scoring` — implement engagement/virality scoring for content
- Called by `cook` (L1) when content project detected
- Called by `marketing` (L2) when creating blog content

## Skills Included

| Skill | Model | Description |
|-------|-------|-------------|
| [blog-patterns](skills/blog-patterns.md) | sonnet | Post management, RSS, pagination, categories |
| [cms-integration](skills/cms-integration.md) | sonnet | Sanity/Contentful/Strapi, preview, webhooks |
| [mdx-authoring](skills/mdx-authoring.md) | sonnet | Custom components, TOC, syntax highlighting |
| [i18n](skills/i18n.md) | sonnet | Locale routing, translations, hreflang, RTL |
| [seo-patterns](skills/seo-patterns.md) | sonnet | JSON-LD, sitemap, meta tags, Core Web Vitals |
| [video-repurpose](skills/video-repurpose.md) | sonnet | Long→short video pipeline, captions, face-crop. Mode B: trailer and product-demo videos — script, shot list, cut to music, deterministic headless-Chrome render, ffmpeg exports (16:9, 9:16, 1:1), loudness, captions, thumbnail, music licensing, real-UI capture. 3 reference files. |
| [content-scoring](skills/content-scoring.md) | sonnet | Virality scoring, engagement metrics, hook analysis |
| [reference](skills/reference.md) | — | Shared patterns: migration, search, email, perf, analytics, scheduling, a11y, rich media |

## Workflows

| Workflow | Skills Invoked | Trigger |
|----------|----------------|---------|
| New blog from scratch | blog-patterns → mdx-authoring → seo-patterns | `/rune blog-patterns` on empty project |
| CMS migration | cms-integration → seo-patterns → blog-patterns | New CMS detected, old slugs present |
| Launch-ready audit | seo-patterns + blog-patterns + i18n (parallel) | Pre-deploy checklist |
| Multilingual blog | i18n → blog-patterns → seo-patterns | `next-intl` or i18next detected |
| MDX component library | mdx-authoring → blog-patterns | `*.mdx` files without component registry |
| Performance audit | seo-patterns (CWV check) + blog-patterns (images) | LCP > 2.5s detected |
| Search setup | cms-integration + blog-patterns → search integration | Algolia/Meilisearch env vars detected |
| Trailer / product video | video-repurpose (Mode B) ← `@rune/gamedev` cinematic-scenes for 3D picture, or real-UI capture | "trailer", "promo video", "product video", "feature video" |
| Video on a landing page | video-repurpose (Mode B exports + poster) → `@rune/ui` landing-patterns budgets → seo-patterns (VideoObject) | Hero loop, demo embed |

## Connections

```
Calls → research (L3): SEO data and competitor analysis
Calls → marketing (L2): content promotion
Calls → @rune/ui (L4): typography system, article layout patterns, palette for content sites; web budgets and fallbacks for pages that embed video or 3D
Calls → @rune/gamedev (L4): cinematic-scenes supplies the 3D picture, shot table and music clock for rendered trailers
Called By ← cook (L1): when content project detected
Called By ← marketing (L2): when creating blog content
```

| Pack | Connection | When |
|------|-----------|------|
| `@rune/analytics` | Page views, scroll depth, read time events → analytics pipeline | Any content site with tracking |
| `@rune/ui` | Article layout components, image galleries, typography system | Custom component-heavy MDX sites |
| `@rune/saas` | Auth-gated content (members-only posts), subscription paywalls | Premium content model |
| `@rune/ecommerce` | Product-linked blog posts, shoppable content, affiliate links; product videos and 1:1 / 9:16 ad cuts | Commerce + content hybrid sites |
| `@rune/gamedev` | `cinematic-scenes` — the film look, shot table and music clock for rendered 3D trailers | Trailer from a three.js scene |
| `@rune/saas` | Feature videos rendered from the real UI for release notes and onboarding | Product launches |

## Constraints

1. MUST implement a redirect map for CMS slug changes — old URLs otherwise 404.
2. MUST configure a fallback to the default locale — a missing translation key otherwise shows the raw key string.
3. MUST register a fallback component for MDX — a removed custom component otherwise crashes the build.
4. MUST update the search index in the CMS publish webhook — otherwise the index drifts from published content.
5. MUST preprocess audio for silence before Whisper large-v3 — silence > 2s causes hallucinations.
6. MUST use exponential backoff for yt-dlp — YouTube bot detection returns HTTP 429.
7. MUST exclude draft/unpublished pages from the sitemap and add `noindex` to draft previews.
8. MUST generate `hreflang` tags from route params, not hardcoded values.
9. MUST render videos from the page's own time (`t = frame / fps`, seeded randomness) — never wall-clock time — so a render is repeatable and in sync with the audio.
10. MUST use only royalty-free or procedurally generated music (and licensed voices/SFX), and MUST keep the licence/credits file with the project; never ship commercial or non-commercial-only tracks.
11. MUST record the real app UI with fixture data and a demo account only — never customer data, real emails, tokens or a personal login.
12. MUST ship captions (sidecar WebVTT/SRT, or burned in for social) for any video with speech and for every social cut, and a poster/thumbnail that matches the first frame.
13. MUST normalise the final mix to the loudness target (−14 LUFS web/social, true peak ≤ −1 dBTP) and encode web MP4s with `yuv420p` and `+faststart`.
14. MUST get approval of the shot table and storyboard contact sheet before the long render, and MUST NOT claim features the product does not have today.

## Sharp Edges

| Failure Mode | Severity | Mitigation |
|---|---|---|
| CMS slug change breaks all inbound links (404 on old URLs) | HIGH | Implement redirect map in CMS; check for broken links on content publish webhook |
| Missing translation key shows raw key string to users | HIGH | Configure fallback to default locale; run missing key detection in CI |
| MDX build crashes because custom component removed but still referenced | HIGH | Register fallback component that renders warning in dev, empty div in prod |
| Search index out of sync after CMS publish | HIGH | Trigger index update in CMS publish webhook, same endpoint as ISR revalidation |
| Whisper large-v3 halluccinates on audio silence | HIGH | Preprocess audio: detect silence > 2s, split segments, skip silent chunks |
| yt-dlp breaks on YouTube bot detection (HTTP 429) | HIGH | Use browser-mimicking headers, exponential backoff, rotate user agents |
| Sitemap includes draft/unpublished pages | MEDIUM | Filter sitemap to `status === 'published'` only; add `noindex` to draft preview pages |
| `hreflang` tags point to wrong locale | MEDIUM | Generate hreflang from route params, not hardcoded; test with hreflang validator |
| Frame render reads `Date.now()`/`performance.now()`/`Math.random()` — frames differ per run and drift from the music | HIGH | Drive the page from `T = i / fps`, seed the PRNG, run the determinism check (hash frames twice) before the long render |
| Music or SFX of unclear licence in a published video (Content ID claim, takedown, legal exposure) | HIGH | Royalty-free/procedural only; `LICENSE-music.txt` or `credits.json` committed next to the audio |
| Real customer data, emails or tokens visible in a UI capture | HIGH | Seeded demo workspace + `storageState`; review frames before publishing |
| Concatenating raw H.264/HEVC chunks loses B-frame timestamps — frames jump back | MEDIUM | Encode each chunk to MP4 first, join with the concat demuxer and `-c copy` |
| Centre-cropping 16:9 to 9:16 cuts off the subject and captions | MEDIUM | Re-render at 1080×1920 with an aspect-aware camera/layout; use the crop only for flat captures; check safe areas |
| Video louder than the platform target gets turned down, or clips (true peak > 0 dBTP) | MEDIUM | Two-pass `loudnorm` to −14 LUFS, TP −1.5; verify with `ebur128` |

## Done When

- Blog architecture set up with pagination, RSS feed, and canonical URLs all resolving correctly
- CMS integration live with preview mode, publish webhooks triggering ISR revalidation and search index updates
- All translation keys resolved with fallback locale — no raw keys visible in any locale
- SEO audit passing: valid JSON-LD structured data, complete sitemap (published pages only), and hreflang tags verified
- Trailer / product video (Mode B, when requested): script, approved shot table and storyboard; deterministic render verified (same frame hash twice); cuts frame-snapped to the music; 16:9, 9:16 and 1:1 exports with loudness at target; captions, thumbnail and poster done; music licence file committed; capture/render scripts and fixtures kept so the video regenerates (checklists in each `video-repurpose/references/` file)

## Cost Profile

~16,000–28,000 tokens per full pack run (all 7 skills). Individual skill: ~2,000–5,000 tokens. Sonnet default. Use haiku for detection scans and alt-text audits; escalate to sonnet for CMS integration, SEO audit, video pipeline, and content scoring. `video-repurpose` Mode B reads its references on demand (~2,500–4,500 tokens each: `trailer-pipeline`, `render-and-encode`, `ui-recording`); a full trailer run is ~10,000–14,000 tokens plus render time, which is compute, not tokens.
