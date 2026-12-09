/**
 * Public site hygiene: every page has the SEO head (title, description, canonical, Open Graph, Twitter card,
 * valid JSON-LD), is listed in sitemap.xml, and every in-site link or #anchor resolves. Catches a renamed
 * section id or a forgotten page before the live site does.
 */
import assert from 'node:assert';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const DOCS = join(ROOT, 'docs');
const BASE = 'https://rune-kit.github.io/rune/';

// file (relative to docs/) -> public path
const PAGES = {
  'index.html': '',
  'pro.html': 'pro.html',
  'business.html': 'business.html',
  'vietnam-compliance.html': 'vietnam-compliance.html',
  'serve.html': 'serve.html',
  'mesh.html': 'mesh.html',
  'guides/index.html': 'guides/',
  'skills/index.html': 'skills/',
  'changelog.html': 'changelog.html',
};

const read = (rel) => readFileSync(join(DOCS, rel), 'utf8');
const meta = (html, re) => html.match(re)?.[1];
const idsOf = (html) => new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));

describe('site SEO head', () => {
  for (const [file, path] of Object.entries(PAGES)) {
    describe(file, () => {
      const html = read(file);
      const title = meta(html, /<title>([^<]+)<\/title>/);
      const desc = meta(html, /<meta name="description" content="([^"]*)"/);

      test('title and description are present and sensibly sized', () => {
        assert.ok(title && title.length >= 15 && title.length <= 80, `title length ${title?.length}`);
        assert.ok(desc && desc.length >= 60 && desc.length <= 170, `description length ${desc?.length}`);
      });

      test('canonical, Open Graph and Twitter card', () => {
        assert.strictEqual(meta(html, /<link rel="canonical" href="([^"]+)"/), BASE + path);
        assert.strictEqual(meta(html, /<meta property="og:url" content="([^"]+)"/), BASE + path);
        assert.ok(meta(html, /<meta property="og:title" content="([^"]+)"/), 'og:title');
        assert.ok(meta(html, /<meta property="og:description" content="([^"]+)"/), 'og:description');
        assert.match(meta(html, /<meta property="og:image" content="([^"]+)"/) ?? '', /^https:\/\/.+\.png$/);
        assert.strictEqual(meta(html, /<meta name="twitter:card" content="([^"]+)"/), 'summary_large_image');
      });

      test('JSON-LD blocks parse', () => {
        const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(
          (m) => m[1],
        );
        assert.ok(blocks.length >= 1, 'no JSON-LD');
        for (const b of blocks) JSON.parse(b);
      });

      test('exactly one h1 and every <img> has alt', () => {
        if (file !== 'changelog.html') assert.strictEqual((html.match(/<h1[\s>]/g) || []).length, 1, 'h1 count');
        for (const m of html.matchAll(/<img\b[^>]*>/g)) assert.match(m[0], /\balt="/, `img without alt: ${m[0]}`);
      });

      test('listed in sitemap.xml and llms.txt', () => {
        const sitemap = read('sitemap.xml');
        assert.ok(sitemap.includes(`<loc>${BASE}${path}</loc>`), `${path || '/'} missing from sitemap.xml`);
        assert.ok(read('llms.txt').includes(BASE + path), `${BASE + path} missing from llms.txt`);
      });
    });
  }

  test('landing JSON-LD carries the three offers and a FAQ that matches the visible questions', () => {
    const html = read('index.html');
    const ld = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
    const app = ld['@graph'].find((n) => n['@type'] === 'SoftwareApplication');
    assert.deepStrictEqual(
      app.offers.map((o) => [o.name, o.price]),
      [
        ['Rune Free', '0'],
        ['Rune Pro', '49'],
        ['Rune Business', '149'],
      ],
    );
    const faq = ld['@graph'].find((n) => n['@type'] === 'FAQPage');
    assert.ok(faq.mainEntity.length >= 5);
    for (const q of faq.mainEntity)
      assert.ok(html.includes(`<summary>${q.name}</summary>`), `FAQ not visible: ${q.name}`);
  });

  test('robots.txt points at the sitemap; llms-full.txt exists', () => {
    assert.match(read('robots.txt'), /^Sitemap: https:\/\/rune-kit\.github\.io\/rune\/sitemap\.xml$/m);
    assert.ok(read('llms-full.txt').startsWith('# '));
  });

  test('Vietnam-compliance slots exist on the landing page and on business.html', () => {
    assert.match(read('index.html'), /id="vn-compliance-verified"[^>]*data-slot="vn-compliance-landing"/);
    assert.match(read('business.html'), /id="vn-compliance-verified"[^>]*data-slot="vn-compliance-business"/);
    assert.match(read('business.html'), /id="vn-compliance-guides"[^>]*data-slot="vn-compliance-guides"/);
  });
});

describe('site internal links', () => {
  const idCache = new Map();
  const idsFor = (file) => {
    if (!idCache.has(file)) idCache.set(file, idsOf(readFileSync(file, 'utf8')));
    return idCache.get(file);
  };

  for (const file of Object.keys(PAGES)) {
    test(`${file}: relative links and anchors resolve`, () => {
      const html = read(file).replace(/<!--[\s\S]*?-->/g, '');
      const here = join(DOCS, file);
      const broken = [];
      for (const m of html.matchAll(/\b(?:href|src)="([^"#][^"]*|#[^"]*)"/g)) {
        const href = m[1];
        if (/^(?:[a-z]+:|\/\/|data:|mailto:)/i.test(href) || href.includes('${')) continue;
        const [pathPart, frag] = href.split('#');
        let target = pathPart ? resolve(dirname(here), pathPart.split('?')[0]) : here;
        if (pathPart?.endsWith('/') || (pathPart && !/\.[a-z0-9]+$/i.test(pathPart.split('?')[0])))
          target = join(target, 'index.html');
        if (!existsSync(target)) {
          broken.push(href);
          continue;
        }
        if (frag && /\.html$/.test(target) && !idsFor(target).has(frag)) broken.push(href);
      }
      assert.deepStrictEqual(broken, [], `broken links in ${file}`);
    });
  }
});
