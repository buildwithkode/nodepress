import { BadRequestException } from '@nestjs/common';
import { contentTypePath } from './content-type-name';

/**
 * Where a content type's entries live on the website ("URL pattern"), e.g.
 * "/blog/{slug}", "{localePrefix}/blog/{slug}" or "https://shop.example/p/{slug}".
 * The CMS doesn't render the site, so sitemaps, canonical links, slug-change
 * redirects and the SEO audit all build page addresses from this.
 *
 *   {slug}          the entry's slug
 *   {locale}        the entry's language code (en, fr, pt-BR)
 *   {localePrefix}  "" for the default language, "/fr" for the others
 */
export const URL_PATTERN_PLACEHOLDERS = ['{slug}', '{locale}', '{localePrefix}'] as const;
export const URL_PATTERN_MAX_LENGTH = 500;

/** A path ("/blog/{slug}") or an http(s) URL template, or empty to clear it. Used by the DTOs' @Matches. */
export const URL_PATTERN_SHAPE = /^((\/|\{localePrefix\})[^\s]*|https?:\/\/[^\s]+)?$/i;

/** Checks a URL pattern and returns what to store: the trimmed pattern, or null to clear it. */
export function normalizeUrlPattern(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') throw new BadRequestException('urlPattern must be a string');
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.length > URL_PATTERN_MAX_LENGTH) {
    throw new BadRequestException(`urlPattern must be at most ${URL_PATTERN_MAX_LENGTH} characters`);
  }
  if (!URL_PATTERN_SHAPE.test(trimmed)) {
    throw new BadRequestException('urlPattern must be a path starting with / (e.g. /blog/{slug}) or an http(s) URL');
  }
  const unknown = (trimmed.match(/\{[^}]*\}/g) ?? []).filter((p) => !(URL_PATTERN_PLACEHOLDERS as readonly string[]).includes(p));
  if (unknown.length) {
    throw new BadRequestException(`urlPattern: unknown placeholder ${unknown[0]} — use ${URL_PATTERN_PLACEHOLDERS.join(', ')}`);
  }
  if (/[?#]/.test(trimmed)) throw new BadRequestException('urlPattern is a page address — leave out ? and #');
  const authority = trimmed.match(/^https?:\/\/[^/]*/i)?.[0] ?? '';
  if (authority.includes('{')) throw new BadRequestException('urlPattern placeholders are not allowed in the host');
  try {
    new URL(fill(trimmed, 'x', 'en', ''), 'https://site.invalid');
  } catch {
    throw new BadRequestException('urlPattern is not a valid address');
  }
  return trimmed;
}

function fill(pattern: string, slug: string, locale: string, localePrefix: string): string {
  return pattern
    .replace(/\{slug\}/g, slug)
    .replace(/\{localePrefix\}/g, localePrefix)
    .replace(/\{locale\}/g, locale);
}

export interface UrlContentType {
  name: string;
  urlPattern?: string | null;
  previewUrl?: string | null;
}

/** Longest page path an entry may store (`seo.path`). */
export const PAGE_PATH_MAX_LENGTH = 500;
/** A page path typed on the entry: "/" or "/about-us" — no host, query, fragment or spaces. */
export const PAGE_PATH_SHAPE = /^\/[^\s?#]*$/;

/** The entry's own page path (`seo.path`, set in the page editor), or null when it has none. */
export function pagePathOf(seo: unknown): string | null {
  const v = seo && typeof seo === 'object' ? (seo as { path?: unknown }).path : null;
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t && t.length <= PAGE_PATH_MAX_LENGTH && PAGE_PATH_SHAPE.test(t) ? t : null;
}

/**
 * An entry's address on the site: a path ("/blog/hello") or, for an absolute
 * pattern, a full URL. The entry's own page path (`seo.path`) wins. Without a pattern: a previewUrl whose path holds {slug}
 * (and no {token}), else "{localePrefix}/{type}/{slug}" like the public API path.
 */
export function entryPath(ct: UrlContentType, slug: string, locale: string, defaultLocale: string, seo?: unknown): string {
  const own = pagePathOf(seo);
  if (own) return own;
  const localePrefix = locale && locale !== defaultLocale ? `/${encodeURIComponent(locale)}` : '';
  const s = encodeURIComponent(slug);
  const pattern = ct.urlPattern?.trim();
  if (pattern) {
    const filled = fill(pattern, s, encodeURIComponent(locale), localePrefix);
    if (/^https?:\/\//i.test(filled)) return filled;
    return ('/' + filled).replace(/\/{2,}/g, '/');
  }
  const preview = ct.previewUrl?.trim();
  if (preview) {
    const path = preview.replace(/^https?:\/\/[^/?#]*/i, '').replace(/[?#].*$/, '') || '/';
    if (path.includes('{slug}') && !path.includes('{token}')) {
      return path.replace(/\{slug\}/g, s).replace(/\{locale\}/g, encodeURIComponent(locale));
    }
  }
  return `${localePrefix}/${contentTypePath(ct.name)}/${s}`;
}

/** Absolute URL of an entry: `entryPath` on top of the website address (no trailing slash). */
export function entryUrl(websiteUrl: string, ct: UrlContentType, slug: string, locale: string, defaultLocale: string, seo?: unknown): string {
  const path = entryPath(ct, slug, locale, defaultLocale, seo);
  return /^https?:\/\//i.test(path) ? path : `${websiteUrl.replace(/\/+$/, '')}${path}`;
}
