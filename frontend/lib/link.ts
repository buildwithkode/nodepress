/**
 * Link field values (`type: 'link'`): `{ url, title?, target? }`, the shape of ACF's Link field.
 * Mirrors backend/src/fields/link.ts — keep them in step.
 */
export interface LinkValue {
  url: string;
  title?: string;
  target?: '_blank' | '';
}

const LINK_SCHEMES = ['http', 'https', 'mailto', 'tel', 'sms'];
export const LINK_URL_MAX = 2048;
export const LINK_TITLE_MAX = 500;

/** Whether a link may point here: a web address, a path (`/about`, `#faq`, `about`), or mailto:/tel:/sms:. */
export function isValidLinkUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed || trimmed.length > LINK_URL_MAX) return false;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) return false;
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(trimmed)?.[1]?.toLowerCase();
  if (scheme && !LINK_SCHEMES.includes(scheme)) return false;
  return !/^\/\\|^\\/.test(trimmed);
}

/** A stored value as a link, or null (also for the older plain-URL string). */
export function asLink(value: unknown): LinkValue | null {
  if (typeof value === 'string') return value.trim() ? { url: value.trim() } : null;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  if (typeof v.url !== 'string' || !v.url.trim()) return null;
  return {
    url: v.url,
    ...(typeof v.title === 'string' && v.title ? { title: v.title } : {}),
    ...(v.target === '_blank' ? { target: '_blank' as const } : {}),
  };
}

/** What a link reads as in a list or summary: its text, else its address. */
export const linkLabel = (link: LinkValue | null) => (link ? link.title?.trim() || link.url : '');
