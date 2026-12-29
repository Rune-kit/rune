#!/usr/bin/env node

/**
 * teardown-probe.mjs — Playwright probe for UI reference teardown.
 *
 * Captures:
 *   1. tokens.json     — root CSS custom properties + computed surface/ink/radius/shadow/type styles
 *   2. animations.json — Element.prototype.animate() calls, document.getAnimations() timings,
 *                        and computed CSS transition rules on interactive elements
 *   3. frames/*.png    — timestamped before / mid-flight / after screenshots
 *
 * Requires Playwright installed in the project or globally (import('playwright')).
 *
 * Usage:
 *   node extensions/ui/skills/design-decision/references/teardown-probe.mjs \
 *     --url "https://example.com/settings" \
 *     --click "[role='tab']:nth-of-type(2)" \
 *     --out ".rune/teardown/settings" \
 *     --frames "0,80,160,260,400,600,900" \
 *     --viewport "1440x900" \
 *     --scheme "light" \
 *     --reduced-motion "no-preference"
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

function parseArgs(argv) {
  const args = {
    url: '',
    click: '',
    hover: '',
    out: '.rune/teardown/capture',
    frames: [0, 80, 160, 260, 400, 600, 900],
    viewport: '1440x900',
    scheme: 'light',
    reducedMotion: 'no-preference',
    waitAfterLoad: 1200,
  };
  for (let i = 2; i < argv.length; i++) {
    const key = argv[i];
    const val = argv[i + 1];
    if (!val || val.startsWith('--')) continue;
    if (key === '--url') args.url = val;
    else if (key === '--click') args.click = val;
    else if (key === '--hover') args.hover = val;
    else if (key === '--out') args.out = val;
    else if (key === '--frames') args.frames = val.split(',').map((n) => Number(n.trim())).filter(Number.isFinite);
    else if (key === '--viewport') args.viewport = val;
    else if (key === '--scheme') args.scheme = val;
    else if (key === '--reduced-motion') args.reducedMotion = val;
    else if (key === '--wait') args.waitAfterLoad = Number(val) || 1200;
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv);
  if (!args.url) {
    console.error('Missing --url <https://...>');
    process.exit(1);
  }

  let playwright;
  try {
    playwright = await import('playwright');
  } catch {
    console.error('Playwright is not installed. Run: npm i -D playwright');
    process.exit(1);
  }

  const [width, height] = args.viewport.split('x').map((n) => Number(n) || 1440);
  const framesDir = join(args.out, 'frames');
  mkdirSync(framesDir, { recursive: true });

  const browser = await playwright.chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width, height },
    colorScheme: args.scheme === 'dark' ? 'dark' : 'light',
    reducedMotion: args.reducedMotion === 'reduce' ? 'reduce' : 'no-preference',
  });
  const page = await context.newPage();

  // Record Web Animations API calls before any page script runs
  await page.addInitScript(() => {
    window.__RUNE_ANIMS__ = [];
    const origAnimate = Element.prototype.animate;
    Element.prototype.animate = function patchedAnimate(keyframes, options) {
      const target =
        this.getAttribute?.('data-testid') ||
        this.getAttribute?.('aria-label') ||
        (this.tagName ? this.tagName.toLowerCase() + (this.className && typeof this.className === 'string' ? '.' + this.className.trim().split(/\s+/).slice(0, 2).join('.') : '') : 'unknown');
      window.__RUNE_ANIMS__.push({
        source: 'Element.animate',
        at: Math.round(performance.now()),
        target,
        options: typeof options === 'number' ? { duration: options } : options || {},
        keyframes: Array.isArray(keyframes) ? keyframes.slice(0, 6) : keyframes,
      });
      return origAnimate.call(this, keyframes, options);
    };
  });

  await page.goto(args.url, { waitUntil: 'networkidle' });
  await page.waitForTimeout(args.waitAfterLoad);

  // 1. Extract visual & layout tokens
  const tokens = await page.evaluate(() => {
    const rootStyle = getComputedStyle(document.documentElement);
    const cssVars = {};
    for (const sheet of Array.from(document.styleSheets)) {
      try {
        for (const rule of Array.from(sheet.cssRules || [])) {
          if (rule.selectorText === ':root' || rule.selectorText === 'html') {
            for (const prop of Array.from(rule.style)) {
              if (prop.startsWith('--')) {
                cssVars[prop] = rootStyle.getPropertyValue(prop).trim();
              }
            }
          }
        }
      } catch {
        // cross-origin stylesheet
      }
    }
    const sample = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const cs = getComputedStyle(el);
      return {
        selector: sel,
        bg: cs.backgroundColor,
        color: cs.color,
        fontFamily: cs.fontFamily,
        fontSize: cs.fontSize,
        fontWeight: cs.fontWeight,
        letterSpacing: cs.letterSpacing,
        borderRadius: cs.borderRadius,
        border: cs.border,
        boxShadow: cs.boxShadow,
        padding: cs.padding,
      };
    };
    return {
      url: location.href,
      title: document.title,
      cssVars,
      samples: {
        body: sample('body'),
        h1: sample('h1'),
        card: sample('[class*="card"], article, section'),
        button: sample('button'),
        input: sample('input'),
      },
    };
  });

  // 2. Capture before frame + trigger interaction + capture mid-flight frames
  const sortedFrames = [...new Set(args.frames)].sort((a, b) => a - b);
  await page.screenshot({ path: join(framesDir, 'before.png') });

  const start = Date.now();
  if (args.hover) {
    await page.locator(args.hover).first().hover();
  }
  if (args.click) {
    await page.locator(args.click).first().click();
  }

  const liveAnims = [];
  for (const targetMs of sortedFrames) {
    const elapsed = Date.now() - start;
    if (targetMs > elapsed) {
      await page.waitForTimeout(targetMs - elapsed);
    }
    const tag = String(targetMs).padStart(4, '0');
    await page.screenshot({ path: join(framesDir, `t-${tag}ms.png`) });

    const snap = await page.evaluate((ms) => {
      return document.getAnimations().map((a) => {
        const timing = a.effect?.getTiming?.() || {};
        const target = a.effect?.target;
        const label = target
          ? target.getAttribute?.('data-testid') ||
            target.getAttribute?.('aria-label') ||
            target.tagName.toLowerCase() +
              (typeof target.className === 'string' && target.className.trim()
                ? '.' + target.className.trim().split(/\s+/).slice(0, 2).join('.')
                : '')
          : 'unknown';
        return {
          capturedAtMs: ms,
          target: label,
          playState: a.playState,
          currentTime: a.currentTime,
          duration: timing.duration,
          delay: timing.delay,
          easing: timing.easing,
          fill: timing.fill,
          animationName: a.animationName || null,
          transitionProperty: a.transitionProperty || null,
        };
      });
    }, targetMs);
    if (snap.length > 0) liveAnims.push(...snap);
  }

  const recordedCalls = await page.evaluate(() => {
    const cssTransitions = [];
    for (const el of Array.from(document.querySelectorAll('button, a, [role="tab"], [role="dialog"], [role="menu"]')).slice(0, 60)) {
      const cs = getComputedStyle(el);
      if (cs.transitionDuration && cs.transitionDuration !== '0s') {
        cssTransitions.push({
          tag: el.tagName.toLowerCase(),
          role: el.getAttribute('role') || null,
          property: cs.transitionProperty,
          duration: cs.transitionDuration,
          easing: cs.transitionTimingFunction,
        });
      }
    }
    return { waapi: window.__RUNE_ANIMS__ || [], cssTransitions };
  });

  writeFileSync(join(args.out, 'tokens.json'), JSON.stringify(tokens, null, 2));
  writeFileSync(
    join(args.out, 'animations.json'),
    JSON.stringify({ viewport: args.viewport, scheme: args.scheme, reducedMotion: args.reducedMotion, liveAnims, ...recordedCalls }, null, 2),
  );

  await browser.close();
  console.log(`Saved teardown probe output to ${args.out} (${sortedFrames.length + 1} frames, ${liveAnims.length} active animation samples)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
