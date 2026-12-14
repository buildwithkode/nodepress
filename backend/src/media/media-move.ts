/**
 * Pure helpers for moving existing media into the storage the server runs with
 * (media-move.service.ts does the I/O). Kept free of Nest and Prisma so they can
 * be unit tested on their own.
 */

/** The parts of a Media row a move reads. */
export interface MovableMedia {
  id: number;
  filename: string;
  webpFilename: string | null;
  url: string;
  webpUrl: string | null;
  mimetype: string;
  size: number;
}

/**
 * Names NodePress gives uploads (`{timestamp}-{hex}{ext}`) and anything else that
 * is one plain path segment. A move writes files under these names, so a record
 * imported with "../x" or "a/b" is refused rather than written outside the folder.
 */
export function isSafeMediaName(name: string | null | undefined): name is string {
  return !!name && name.length <= 255 && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name) && !name.includes('..');
}

/** True when the file and its WebP sibling already have the links the current storage gives them. */
export function isOnStorage(media: Pick<MovableMedia, 'filename' | 'webpFilename' | 'url' | 'webpUrl'>, urlFor: (name: string) => string): boolean {
  if (media.url !== urlFor(media.filename)) return false;
  if (media.webpFilename && media.webpUrl !== urlFor(media.webpFilename)) return false;
  return true;
}

/** "https://pub-x.r2.dev" for a stored link, or "(unknown)" when it isn't a URL. */
export function originOf(url: string): string {
  try {
    const u = new URL(url);
    return u.origin;
  } catch {
    return '(unknown)';
  }
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Replace each old link with its new one wherever it appears in `text`: plain
 * values, rich-text `src="…"`, links with a query string (`…/a.jpg?w=400`). An old
 * link is only replaced as a whole: `…/a.jpg` leaves `…/a.jpg2` and `…/a.jpg/x`
 * alone. Returns the text unchanged (the same string) when nothing matched.
 */
export function replaceLinks(text: string, links: ReadonlyMap<string, string>): string {
  if (!text || links.size === 0) return text;
  const olds = [...links.keys()].filter((old) => old && text.includes(old));
  if (olds.length === 0) return text;
  // Longest first, so a link that is a prefix of another can't take its place.
  olds.sort((a, b) => b.length - a.length);
  const pattern = new RegExp(`(?:${olds.map(escapeRegExp).join('|')})(?![A-Za-z0-9._~/-])`, 'g');
  return text.replace(pattern, (match) => links.get(match) ?? match);
}

/**
 * The same replacement over a JSON value (entry data, SEO, settings). Links never
 * contain quotes or backslashes, so working on the serialised text is safe.
 * Returns `undefined` when nothing changed.
 */
export function replaceLinksInJson<T>(value: T, links: ReadonlyMap<string, string>): T | undefined {
  if (value === null || value === undefined) return undefined;
  const text = JSON.stringify(value);
  const next = replaceLinks(text, links);
  return next === text ? undefined : (JSON.parse(next) as T);
}

/** Where a stored link points inside this server's own uploads folder, if it does. */
export function localUploadName(url: string, filename: string): boolean {
  try {
    return new URL(url).pathname === `/uploads/${filename}`;
  } catch {
    return false;
  }
}
