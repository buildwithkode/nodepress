import { entryUrl, UrlContentType } from '../common/entry-url';
import { renderJsonLd } from './json-ld';
import type { SeoContext } from './seo-settings';

/** What an entry stores in `seo` (entries/dto/create-entry.dto.ts SeoDto). */
export interface EntrySeo {
  title?: string; description?: string; image?: string; noIndex?: boolean; noFollow?: boolean; noSitemap?: boolean; canonical?: string;
  /** The page's own path on the website ("/about-us"); empty = from the URL pattern. */
  path?: string;
  /** For the editor's checks and the site audit; not part of the page head. */
  focusKeyword?: string;
  ogTitle?: string; ogDescription?: string; ogImage?: string;
  twitterTitle?: string; twitterDescription?: string; twitterImage?: string; twitterCard?: 'summary' | 'summary_large_image';
}

export interface HeadEntry {
  slug: string;
  locale: string;
  seo: unknown;
  /** Entry data already cut to what the public may read. */
  data: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}

export interface HeadContentType extends UrlContentType {
  jsonLd?: string | null;
}

/** Everything a site needs for one page's <head>. */
export interface PageHead {
  title: string;
  description: string | null;
  url: string;
  canonical: string;
  robots: string;
  openGraph: { type: string; title: string; description: string | null; image: string | null; url: string; siteName: string; locale: string };
  twitter: { card: 'summary' | 'summary_large_image'; title: string; description: string | null; image: string | null; site: string | null };
  alternates: Array<{ hreflang: string; href: string }>;
  jsonLd: Record<string, unknown>[] | null;
}

const TITLE_FIELDS = ['title', 'name', 'heading', 'headline'];
const DESCRIPTION_FIELDS = ['description', 'excerpt', 'summary', 'meta_description', 'intro', 'subtitle'];
const IMAGE_FIELDS = ['image', 'featured_image', 'cover_image', 'hero_image', 'thumbnail', 'og_image'];

/** Plain text: tags stripped, entities for the common characters decoded, whitespace collapsed. */
export function plainText(v: unknown): string {
  if (typeof v !== 'string') return '';
  return v
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

/** Cut to `max` characters at a word boundary, with an ellipsis. */
export function clip(text: string, max = 160): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,.;:–-]+$/, '')}…`;
}

const imageUrl = (v: unknown): string => {
  if (Array.isArray(v)) return v.map(imageUrl).find(Boolean) ?? ''; // a multiple image field: its first image
  if (typeof v === 'string') return v.trim();
  if (v && typeof v === 'object' && typeof (v as any).url === 'string') return (v as any).url.trim();
  return '';
};

const firstText = (data: Record<string, unknown>, fields: string[]) => {
  for (const f of fields) {
    const t = plainText(data[f]);
    if (t) return t;
  }
  return '';
};

const absolute = (url: string, websiteUrl: string) =>
  !url ? null : /^https?:\/\//i.test(url) ? url : url.startsWith('/') ? `${websiteUrl}${url}` : url;

/** The title, description and image a page ends up with, and where each came from. */
export function resolvePageSeo(entry: Pick<HeadEntry, 'seo' | 'data' | 'slug'>, ctx: Pick<SeoContext, 'settings'>) {
  const seo = (entry.seo ?? {}) as EntrySeo;
  const data = entry.data ?? {};
  const ownTitle = plainText(seo.title);
  const ownDescription = plainText(seo.description);
  const ownImage = imageUrl(seo.ogImage) || imageUrl(seo.image);
  const fieldImage = IMAGE_FIELDS.map((f) => imageUrl(data[f])).find(Boolean) ?? '';
  const fallbackDescription = firstText(data, DESCRIPTION_FIELDS);
  return {
    seo,
    title: ownTitle || firstText(data, TITLE_FIELDS),
    titleSource: ownTitle ? 'seo' : firstText(data, TITLE_FIELDS) ? 'field' : 'none',
    description: ownDescription || (fallbackDescription ? clip(fallbackDescription) : ''),
    descriptionSource: ownDescription ? 'seo' : fallbackDescription ? 'field' : 'none',
    image: ownImage || fieldImage || ctx.settings.defaultImage || '',
    imageSource: ownImage ? 'seo' : fieldImage ? 'field' : ctx.settings.defaultImage ? 'default' : 'none',
  } as const;
}

export function buildHead(
  entry: HeadEntry,
  ct: HeadContentType,
  ctx: SeoContext & { siteName: string },
  translations: Array<{ locale: string; slug: string; seo?: unknown }> = [],
): PageHead {
  const r = resolvePageSeo(entry, ctx);
  const { seo } = r;
  const url = entryUrl(ctx.websiteUrl, ct, entry.slug, entry.locale, ctx.defaultLocale, entry.seo);
  const rawTitle = r.title || entry.slug;
  const title = ctx.settings.titleTemplate ? ctx.settings.titleTemplate.replace('{title}', rawTitle) : rawTitle;
  const description = r.description || null;
  const image = absolute(r.image, ctx.websiteUrl);
  const ogTitle = plainText(seo.ogTitle) || rawTitle;
  const ogDescription = plainText(seo.ogDescription) || description;
  const ogImage = absolute(imageUrl(seo.ogImage), ctx.websiteUrl) ?? image;
  const twImage = absolute(imageUrl(seo.twitterImage), ctx.websiteUrl) ?? ogImage;

  // Translations at their own addresses point at each other; one shared address needs none.
  const urls = new Map<string, string>();
  for (const t of [{ locale: entry.locale, slug: entry.slug, seo: entry.seo }, ...translations]) {
    urls.set(t.locale, entryUrl(ctx.websiteUrl, ct, t.slug, t.locale, ctx.defaultLocale, t.seo));
  }
  const alternates = new Set(urls.values()).size > 1
    ? [
        ...[...urls].map(([hreflang, href]) => ({ hreflang, href })),
        ...(urls.has(ctx.defaultLocale) ? [{ hreflang: 'x-default', href: urls.get(ctx.defaultLocale)! }] : []),
      ]
    : [];

  return {
    title,
    description,
    url,
    canonical: absolute(seo.canonical?.trim() ?? '', ctx.websiteUrl) ?? url,
    robots: seo.noIndex ? 'noindex, nofollow' : seo.noFollow ? 'index, nofollow' : 'index, follow',
    openGraph: { type: 'website', title: ogTitle, description: ogDescription, image: ogImage, url, siteName: ctx.siteName, locale: entry.locale },
    twitter: {
      card: seo.twitterCard ?? (twImage ? 'summary_large_image' : 'summary'),
      title: plainText(seo.twitterTitle) || ogTitle,
      description: plainText(seo.twitterDescription) || ogDescription,
      image: twImage,
      site: ctx.settings.twitterSite,
    },
    alternates,
    jsonLd: renderJsonLd(ct.jsonLd, {
      title: rawTitle,
      description: description ?? '',
      image: image ?? '',
      url,
      locale: entry.locale,
      slug: entry.slug,
      createdAt: entry.createdAt.toISOString(),
      updatedAt: entry.updatedAt.toISOString(),
      'site.url': ctx.websiteUrl,
      'site.name': ctx.siteName,
      data: entry.data,
    }),
  };
}
