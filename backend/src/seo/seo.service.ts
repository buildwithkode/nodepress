import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { contentTypeName, contentTypePath } from '../common/content-type-name';
import { canonicalLocale } from '../common/slug-locale.util';
import { filterUnauthorizedReadFields } from '../common/field-security.util';
import type { FieldDef } from '../fields/field.types';
import { buildHead, PageHead } from './seo-head';
import { entryUrl } from '../common/entry-url';
import { SeoSettingsService } from './seo-settings';

const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** What an entry's SEO says about being listed: noIndex and "leave out of sitemap" both keep it out. */
export const inSitemap = (seo: unknown) => {
  const s = (seo ?? {}) as { noIndex?: boolean; noSitemap?: boolean };
  return s.noIndex !== true && s.noSitemap !== true;
};

@Injectable()
export class SeoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SeoSettingsService,
  ) {}

  async generateSitemap(): Promise<string> {
    const { websiteUrl, defaultLocale } = await this.settings.context();
    // Content types the public API serves. One whose allowedMethods leaves out
    // "read" (or "list") is private — e.g. store orders — and its slugs must not
    // be advertised here. inSitemap=false types (testimonials, FAQs…) aren't pages.
    const types = await this.prisma.contentType.findMany({
      select: { id: true, name: true, allowedMethods: true, urlPattern: true, previewUrl: true, inSitemap: true },
    });
    const allows = (ct: { allowedMethods: unknown }, method: string) =>
      !Array.isArray(ct.allowedMethods) || (ct.allowedMethods as string[]).includes(method);
    const listed = types.filter((ct) => ct.inSitemap !== false);
    const listPages = listed.filter((ct) => allows(ct, 'list') && !ct.urlPattern);
    const byId = new Map(listed.filter((ct) => allows(ct, 'read')).map((ct) => [ct.id, ct]));

    // Published, non-deleted entries. Entries flagged noIndex or "leave out of
    // sitemap" are dropped — listing them would contradict the author's choice.
    const allEntries = await this.prisma.entry.findMany({
      where: { status: 'published', deletedAt: null, contentTypeId: { in: [...byId.keys()] } },
      select: { slug: true, locale: true, updatedAt: true, seo: true, contentTypeId: true },
      orderBy: { updatedAt: 'desc' },
    });

    // One <url> per address (a pattern without the language gives every
    // translation the same address: the default language's entry wins).
    type Row = { loc: string; lastmod: string; group: string; locale: string };
    const rows = new Map<string, Row>();
    const ordered = [...allEntries].sort((a, b) => Number(b.locale === defaultLocale) - Number(a.locale === defaultLocale));
    for (const e of ordered) {
      if (!inSitemap(e.seo)) continue;
      const ct = byId.get(e.contentTypeId)!;
      const loc = entryUrl(websiteUrl, ct, e.slug, e.locale, defaultLocale, e.seo);
      if (rows.has(loc)) continue;
      rows.set(loc, { loc, lastmod: e.updatedAt.toISOString().split('T')[0], group: `${e.contentTypeId}:${e.slug}`, locale: e.locale });
    }

    // Translations (same type + slug) at different addresses point at each other (hreflang).
    const groups = new Map<string, Row[]>();
    for (const r of rows.values()) groups.set(r.group, [...(groups.get(r.group) ?? []), r]);
    const alternates = (r: Row) => {
      const g = groups.get(r.group)!;
      if (g.length < 2) return '';
      const def = g.find((x) => x.locale === defaultLocale);
      return g.map((x) => `\n    <xhtml:link rel="alternate" hreflang="${xml(x.locale)}" href="${xml(x.loc)}"/>`).join('')
        + (def ? `\n    <xhtml:link rel="alternate" hreflang="x-default" href="${xml(def.loc)}"/>` : '');
    };

    const now = new Date().toISOString().split('T')[0];
    const urlEntries = [
      // Homepage
      `  <url>\n    <loc>${xml(websiteUrl)}/</loc>\n    <lastmod>${now}</lastmod>\n    <changefreq>daily</changefreq>\n    <priority>1.0</priority>\n  </url>`,

      // List pages of types without a URL pattern ("/blog")
      ...listPages.map(
        (ct) =>
          `  <url>\n    <loc>${xml(websiteUrl)}/${contentTypePath(ct.name)}</loc>\n    <lastmod>${now}</lastmod>\n    <changefreq>daily</changefreq>\n    <priority>0.8</priority>\n  </url>`,
      ),

      // Entry pages
      ...[...rows.values()]
        .filter((r) => r.loc !== `${websiteUrl}/`)
        .map((r) =>
          `  <url>\n    <loc>${xml(r.loc)}</loc>\n    <lastmod>${r.lastmod}</lastmod>\n    <changefreq>weekly</changefreq>\n    <priority>0.6</priority>${alternates(r)}\n  </url>`),
    ].join('\n');

    return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${urlEntries}
</urlset>`;
  }

  /**
   * The <head> data of one published page: title (with the site's template),
   * description, canonical, robots, Open Graph, X card, hreflang alternates and
   * JSON-LD — fallbacks applied, only publicly readable fields used.
   */
  async head(type: string, slug: string, locale?: string): Promise<PageHead> {
    const ctx = await this.settings.context();
    const ct = await this.prisma.contentType.findUnique({
      where: { name: contentTypeName(type ?? '') },
      select: { id: true, name: true, schema: true, allowedMethods: true, urlPattern: true, previewUrl: true, jsonLd: true },
    });
    const readable = ct && (!Array.isArray(ct.allowedMethods) || (ct.allowedMethods as string[]).includes('read'));
    const loc = canonicalLocale(locale, ctx.defaultLocale);
    const entry = readable && typeof slug === 'string' && slug
      ? await this.prisma.entry.findFirst({
          where: { contentTypeId: ct.id, slug, locale: loc, status: 'published', deletedAt: null },
          select: { slug: true, locale: true, seo: true, data: true, createdAt: true, updatedAt: true },
        })
      : null;
    if (!ct || !entry) throw new NotFoundException('Page not found');

    const translations = await this.prisma.entry.findMany({
      where: { contentTypeId: ct.id, slug, status: 'published', deletedAt: null, locale: { not: loc } },
      select: { locale: true, slug: true, seo: true },
    });
    const data = filterUnauthorizedReadFields(entry.data as Record<string, any>, ct.schema as unknown as FieldDef[], undefined) ?? {};
    return buildHead(
      { ...entry, data },
      ct,
      ctx,
      translations.filter((t) => (t.seo as { noIndex?: boolean } | null)?.noIndex !== true),
    );
  }

  async generateRobots(): Promise<string> {
    const { websiteUrl } = await this.settings.context();
    const disallow = process.env.ROBOTS_DISALLOW ?? '';
    const lines = [
      'User-agent: *',
      'Allow: /',
      ...(disallow ? disallow.split(',').map((p) => `Disallow: ${p.trim()}`) : []),
      '',
      `Sitemap: ${websiteUrl}/sitemap.xml`,
    ];
    return lines.join('\n');
  }
}
