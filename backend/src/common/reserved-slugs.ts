import { BadRequestException } from '@nestjs/common';
import { SLUG_PATTERN, SLUG_MAX } from './slug-locale.util';

/**
 * Reserved slugs: addresses a content type's entries may not take because the
 * website uses them for its own pages. A site that shows every page at /<slug>
 * (a catch-all route) can't show a page whose slug is one of its fixed routes —
 * /blog, /contact… — so NodePress refuses those slugs instead of letting an
 * editor publish a page that never appears. Stored on ContentType.reservedSlugs.
 */
export const RESERVED_SLUGS_MAX = 200;

/** Checks a list typed in the admin or sent to the API; returns what to store (null when empty). */
export function normalizeReservedSlugs(value: unknown): string[] | null {
  if (value === null || value === undefined) return null;
  if (!Array.isArray(value)) throw new BadRequestException('reservedSlugs must be a list of slugs');
  const out = new Set<string>();
  for (const raw of value) {
    const slug = typeof raw === 'string' ? raw.trim().toLowerCase().replace(/^\/+|\/+$/g, '') : '';
    if (!slug) continue;
    if (slug.length > SLUG_MAX || !SLUG_PATTERN.test(slug)) {
      throw new BadRequestException(`Reserved slug "${String(raw).slice(0, 60)}" isn't a slug — use lowercase letters, numbers and hyphens`);
    }
    out.add(slug);
  }
  if (out.size > RESERVED_SLUGS_MAX) throw new BadRequestException(`At most ${RESERVED_SLUGS_MAX} reserved slugs`);
  return out.size ? [...out] : null;
}

/** The type's reserved slugs as stored (anything malformed is ignored). */
export function reservedSlugsOf(contentType: { reservedSlugs?: unknown }): string[] {
  const v = contentType.reservedSlugs;
  return Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string') : [];
}

/** Throws 400 when `slug` is reserved for this content type. */
export function assertSlugNotReserved(contentType: { reservedSlugs?: unknown }, slug: string): void {
  if (reservedSlugsOf(contentType).includes(slug)) {
    throw new BadRequestException(
      `The slug "${slug}" is reserved: the website uses that address for one of its own pages. Pick another slug.`,
    );
  }
}
