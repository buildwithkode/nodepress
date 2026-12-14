import { cookies, draftMode } from 'next/headers';
import { NodePressError, type Entry } from '@nodepress-cms/client';
import { config, getPreview, pages, PREVIEW_LOCALE_COOKIE, PREVIEW_TOKEN_COOKIE } from '@/lib/cms';

/** The page shown at `/`. Every other page is at /<slug> (app/[slug]). */
export const HOME_SLUG = 'home';

/** Where a page lives on this site. Set the page type's URL pattern in NodePress to match: `/{slug}`. */
export function pagePath(slug: string): string {
  return slug === HOME_SLUG ? '/' : `/${slug}`;
}

/** A page's sections: `{ _layout, ...fields }` from its flexible `sections` field. */
export type Section = { _layout?: string; _key?: string; [field: string]: unknown };

/** The published page, or — in draft mode — the draft the preview token unlocks. Null when there's none. */
export async function loadPage(slug: string): Promise<Entry | null> {
  if ((await draftMode()).isEnabled) {
    const jar = await cookies();
    const token = jar.get(PREVIEW_TOKEN_COOKIE)?.value;
    if (token) {
      try {
        return await getPreview(slug, token, jar.get(PREVIEW_LOCALE_COOKIE)?.value, config.pagesType);
      } catch (err) {
        // Expired token or a different entry: fall back to the published version.
        if (!(err instanceof NodePressError)) throw err;
      }
    }
  }
  try {
    return await pages().get(slug);
  } catch (err) {
    // No such content type yet (no pages), or the CMS is down: show no page.
    if (err instanceof NodePressError) return null;
    throw err;
  }
}

/** The page's sections, in order. */
export function pageSections(entry: Entry): Section[] {
  const sections = entry.data?.sections;
  return Array.isArray(sections) ? sections.filter((s): s is Section => !!s && typeof s === 'object') : [];
}

/** Its title, for the browser tab. */
export function pageTitle(entry: Entry): string {
  const t = entry.data?.title;
  return entry.seo?.title || (typeof t === 'string' && t) || entry.slug;
}
