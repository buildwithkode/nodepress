/**
 * Link field values (`type: 'link'`): `{ url, title?, target? }`, the shape of ACF's Link field.
 * Mirrored by frontend/lib/link.ts — keep them in step.
 */

/** Schemes a link may use. Anything else with a scheme (javascript:, data:, vbscript:…) is refused. */
export const LINK_SCHEMES = ['http', 'https', 'mailto', 'tel', 'sms'] as const;
export const LINK_URL_MAX = 2048;
export const LINK_TITLE_MAX = 500;
const LINK_KEYS = new Set(['url', 'title', 'target']);

/** Why a link URL can't be saved, or null. Relative paths (`/about`, `#faq`, `?q=1`, `about`) are fine. */
export function linkUrlError(url: string): string | null {
  const trimmed = url.trim();
  if (!trimmed) return 'must not be empty';
  if (trimmed.length > LINK_URL_MAX) return `must be at most ${LINK_URL_MAX} characters`;
  // Browsers ignore tabs, newlines and other control characters inside a scheme (`java\tscript:`).
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) return 'must not contain control characters';
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(trimmed)?.[1]?.toLowerCase();
  if (scheme && !(LINK_SCHEMES as readonly string[]).includes(scheme)) {
    return `must be a web address, a path, or a mailto:, tel: or sms: link (not ${scheme}:)`;
  }
  if (/^\/\\|^\\/.test(trimmed)) return 'must not start with a backslash';
  return null;
}

/** Every problem with a link value, as `<path>: <reason>` lines. */
export function linkValueErrors(value: unknown, path: string): string[] {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return [`${path}: must be a { url, title, target } object`];
  }
  const link = value as Record<string, unknown>;
  const errors: string[] = [];
  for (const key of Object.keys(link)) {
    if (!LINK_KEYS.has(key)) errors.push(`${path}.${key}: unknown key (a link has url, title and target)`);
  }
  if (typeof link.url !== 'string') errors.push(`${path}.url: must be a string`);
  else {
    const reason = linkUrlError(link.url);
    if (reason) errors.push(`${path}.url: ${reason}`);
  }
  if (link.title !== undefined && link.title !== null) {
    if (typeof link.title !== 'string') errors.push(`${path}.title: must be a string`);
    else if (link.title.length > LINK_TITLE_MAX) errors.push(`${path}.title: must be at most ${LINK_TITLE_MAX} characters`);
  }
  if (link.target !== undefined && link.target !== null && link.target !== '' && link.target !== '_blank') {
    errors.push(`${path}.target: must be "_blank" or empty`);
  }
  return errors;
}
