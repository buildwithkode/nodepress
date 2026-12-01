import { BadRequestException } from '@nestjs/common';
import { buildHead, clip, plainText } from './seo-head';
import { normalizeJsonLd, renderJsonLd } from './json-ld';
import { auditPages } from './seo-audit.service';
import { normalizeSeoSettings, EMPTY_SEO_SETTINGS } from './seo-settings';

const ctx = (settings = {}) => ({
  settings: { ...EMPTY_SEO_SETTINGS, ...settings },
  websiteUrl: 'https://site.example',
  defaultLocale: 'en',
  siteName: 'Wellness',
});
const entry = (seo: unknown, data: Record<string, unknown> = {}, extra = {}) => ({
  slug: 'hello', locale: 'en', seo, data,
  createdAt: new Date('2026-01-01T00:00:00Z'), updatedAt: new Date('2026-02-01T00:00:00Z'), ...extra,
});
const ct = { name: 'blog_post', urlPattern: '{localePrefix}/blog/{slug}' };

describe('buildHead', () => {
  it('falls back from SEO fields to entry fields to site defaults, and applies the title template', () => {
    const head = buildHead(entry(null, { title: 'Hello world', excerpt: '<p>A short <b>intro</b> &amp; more.</p>' }), ct,
      ctx({ titleTemplate: '{title} | Wellness', defaultImage: '/og.png', twitterSite: '@well' }));
    expect(head.title).toBe('Hello world | Wellness');
    expect(head.description).toBe('A short intro & more.');
    expect(head.url).toBe('https://site.example/blog/hello');
    expect(head.canonical).toBe('https://site.example/blog/hello');
    expect(head.robots).toBe('index, follow');
    expect(head.openGraph).toMatchObject({ title: 'Hello world', image: 'https://site.example/og.png', siteName: 'Wellness' });
    expect(head.twitter).toMatchObject({ card: 'summary_large_image', site: '@well', title: 'Hello world' });
  });

  it('uses the page\'s own SEO, Open Graph and X values first', () => {
    const head = buildHead(entry({
      title: 'SEO title', description: 'SEO description', image: 'https://cdn.example/a.jpg', noIndex: true,
      canonical: '/blog/original', ogTitle: 'OG', ogImage: 'https://cdn.example/og.jpg', twitterTitle: 'TW', twitterCard: 'summary',
    }, { title: 'Field title' }), ct, ctx());
    expect(head.title).toBe('SEO title');
    expect(head.canonical).toBe('https://site.example/blog/original');
    expect(head.robots).toBe('noindex, nofollow');
    expect(head.openGraph).toMatchObject({ title: 'OG', description: 'SEO description', image: 'https://cdn.example/og.jpg' });
    expect(head.twitter).toMatchObject({ card: 'summary', title: 'TW', image: 'https://cdn.example/og.jpg' });
  });

  it('nofollow keeps the page indexed but tells crawlers not to follow its links', () => {
    expect(buildHead(entry({ noFollow: true }, { title: 'x' }), ct, ctx()).robots).toBe('index, nofollow');
    expect(buildHead(entry({ noFollow: true, noIndex: true }, { title: 'x' }), ct, ctx()).robots).toBe('noindex, nofollow');
  });

  it('lists translations at their own addresses as alternates, with x-default', () => {
    const head = buildHead(entry(null, { title: 'x' }), ct, ctx(), [{ locale: 'fr', slug: 'hello' }]);
    expect(head.alternates).toEqual([
      { hreflang: 'en', href: 'https://site.example/blog/hello' },
      { hreflang: 'fr', href: 'https://site.example/fr/blog/hello' },
      { hreflang: 'x-default', href: 'https://site.example/blog/hello' },
    ]);
    expect(buildHead(entry(null, {}), { name: 'page', urlPattern: '/{slug}' }, ctx(), [{ locale: 'fr', slug: 'hello' }]).alternates).toEqual([]);
  });

  it('fills the JSON-LD template, keeping types and dropping empty values', () => {
    const tpl = JSON.stringify({
      '@context': 'https://schema.org', '@type': 'Article', headline: '{{title}}', url: '{{url}}',
      image: '{{data.cover}}', datePublished: '{{createdAt}}', wordCount: '{{data.words}}', author: { name: '{{data.author}}' },
      publisher: { name: '{{site.name}}' }, about: 'Post: {{title}}',
    });
    const head = buildHead(entry(null, { title: 'Hi', cover: { url: 'https://cdn.example/c.jpg', alt: '' }, words: 420 }), { ...ct, jsonLd: tpl }, ctx());
    expect(head.jsonLd).toEqual([{
      '@context': 'https://schema.org', '@type': 'Article', headline: 'Hi', url: 'https://site.example/blog/hello',
      image: 'https://cdn.example/c.jpg', datePublished: '2026-01-01T00:00:00.000Z', wordCount: 420,
      publisher: { name: 'Wellness' }, about: 'Post: Hi',
    }]);
  });
});

describe('text helpers', () => {
  it('plainText strips tags and clip cuts at a word', () => {
    expect(plainText('<h1>A&nbsp;b</h1>\n c')).toBe('A b c');
    expect(clip('alpha beta gamma delta', 15)).toBe('alpha beta…');
    expect(clip('short', 15)).toBe('short');
  });
});

describe('normalizeJsonLd', () => {
  it('accepts objects and lists with known placeholders; blank clears', () => {
    expect(normalizeJsonLd(' {"a":"{{title}}","b":"{{data.x.y}}"} ')).toBe('{"a":"{{title}}","b":"{{data.x.y}}"}');
    expect(normalizeJsonLd('[{"a":1}]')).toBe('[{"a":1}]');
    expect(normalizeJsonLd('')).toBeNull();
  });
  it.each([['{bad'], ['"text"'], ['{"a":"{{secret}}"}']])('refuses %s', (v) => {
    expect(() => normalizeJsonLd(v)).toThrow(BadRequestException);
  });
  it('renders nothing for a broken stored template', () => {
    expect(renderJsonLd('{nope', {})).toBeNull();
  });
});

describe('auditPages', () => {
  const page = (id: number, seo: unknown, data: Record<string, unknown>, locale = 'en') =>
    ({ id, slug: `p${id}`, locale, seo, data, contentType: 'blog', url: `https://s/p${id}` });

  it('checks the focus keyword against the title and description, and flags pages sharing one', () => {
    const seo = (title: string, description: string, focusKeyword?: string) =>
      ({ title, description, image: 'https://x/i.jpg', ...(focusKeyword ? { focusKeyword } : {}) });
    const desc = 'A description that is long enough to be a proper search snippet, about yoga retreats.';
    const r = auditPages([
      page(1, seo('Yoga Retreats in the Himalayas for Beginners', desc, '  Yoga   retreats ') , {}),
      page(2, seo('Meditation weekends by the sea for everyone', 'Quiet weekends of guided meditation by the sea, open to every level of practice.', 'yoga retreats'), {}),
      page(3, seo('Another perfectly reasonable page title here', 'Yet another description long enough to be a proper search snippet here.'), {}),
      page(4, seo('Yoga retreats in France for beginners all year', desc, 'yoga retreats'), {}, 'fr'),
    ], null);
    const issues = (id: number) => r.details.find((p) => p.entryId === id)?.issues ?? [];
    expect(issues(1)).toEqual(['duplicate_keyword']);
    expect(issues(2)).toEqual(expect.arrayContaining(['keyword_not_in_title', 'keyword_not_in_description', 'duplicate_keyword']));
    expect(issues(3)).toEqual([]); // no keyword, no keyword checks
    expect(issues(4)).toEqual([]); // the same keyword in another language is fine
  });

  it('finds missing, short and duplicate values and scores the site', () => {
    const good = { title: 'A perfectly reasonable page title here', description: 'A description that is long enough to be a proper search snippet for this page.', image: 'https://x/i.jpg' };
    const r = auditPages([
      page(1, good, {}),
      page(2, { ...good, description: 'Another description that is long enough to be a good search snippet too.' }, {}),
      page(3, null, {}),
      page(4, good, {}, 'fr'), // same wording, other language: not a duplicate
    ], null);
    expect(r.pages).toBe(4);
    expect(r.summary).toMatchObject({ duplicate_title: 2, missing_title: 1, missing_description: 1, missing_image: 1 });
    expect(r.summary).not.toHaveProperty('duplicate_description');
    expect(r.details.find((d) => d.entryId === 3)!.issues).toEqual(['missing_title', 'missing_description', 'missing_image']);
    expect(r.details.find((d) => d.entryId === 4)).toBeUndefined();
    expect(r.score).toBe(Math.round(((0.75 + 0.75 + 0.4 + 1) / 4) * 100));
  });

  it('counts fallbacks from fields as warnings, and a site default image as an image', () => {
    const r = auditPages([page(1, null, { title: 'A perfectly reasonable page title here', excerpt: 'x'.repeat(100) })], '/og.png');
    expect(r.details[0].issues).toEqual(['no_seo_title', 'no_seo_description']);
    expect(r.score).toBe(80);
  });
});

describe('normalizeSeoSettings', () => {
  it('cleans values and merges into the current settings', () => {
    expect(normalizeSeoSettings({ websiteUrl: 'https://site.example/', twitterSite: 'brand', titleTemplate: '{title} · B' }, { ...EMPTY_SEO_SETTINGS, defaultImage: '/og.png' }))
      .toEqual({ websiteUrl: 'https://site.example', twitterSite: '@brand', titleTemplate: '{title} · B', defaultImage: '/og.png' });
    expect(normalizeSeoSettings({ websiteUrl: '' }, { ...EMPTY_SEO_SETTINGS, websiteUrl: 'https://a' }).websiteUrl).toBeNull();
  });
  it.each([[{ websiteUrl: 'ftp://x' }], [{ titleTemplate: 'no placeholder' }], [{ twitterSite: '@bad handle' }], [{ defaultImage: 'og.png' }], [[]]])('refuses %j', (v) => {
    expect(() => normalizeSeoSettings(v)).toThrow(BadRequestException);
  });
});
