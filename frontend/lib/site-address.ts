'use client';

import { useEffect, useState } from 'react';
import api from '@/lib/axios';

/**
 * The website's base address, set once on the SEO page (Website address). Page addresses and
 * Live Preview are built on it, so changing it there changes them everywhere.
 */
export interface SiteAddress {
  /** The address in use: the SEO setting, else the server's SITE_URL. No trailing slash. */
  websiteUrl: string;
  /** True when it was set on the SEO page. Live Preview needs this (SITE_URL is often the admin). */
  websiteUrlSet: boolean;
  defaultLocale: string;
}

let pending: Promise<SiteAddress | null> | null = null;

function load(): Promise<SiteAddress | null> {
  pending ??= api.get('/seo/site').then((r) => r.data as SiteAddress).catch(() => {
    pending = null; // try again next time
    return null;
  });
  return pending;
}

/** Call after the SEO settings change, so editors opened later read the new address. */
export function forgetSiteAddress() {
  pending = null;
}

/** The site address, loaded once per page load (null until it arrives or if it can't be read). */
export function useSiteAddress(): SiteAddress | null {
  const [site, setSite] = useState<SiteAddress | null>(null);
  useEffect(() => {
    let live = true;
    void load().then((s) => { if (live) setSite(s); });
    return () => { live = false; };
  }, []);
  return site;
}

const typePath = (name: string) => name.toLowerCase().replace(/_/g, '-');

interface UrlType { name: string; urlPattern?: string | null; previewUrl?: string | null }

/** An entry's address on the website. Mirrors entryPath/entryUrl in backend/src/common/entry-url.ts — keep them in step. */
export function entryAddress(site: SiteAddress, ct: UrlType, slug: string, locale: string): string {
  const localePrefix = locale && locale !== site.defaultLocale ? `/${encodeURIComponent(locale)}` : '';
  const s = encodeURIComponent(slug);
  const base = site.websiteUrl.replace(/\/+$/, '');
  const pattern = ct.urlPattern?.trim();
  let path: string | null = null;
  if (pattern) {
    const filled = pattern.replace(/\{slug\}/g, s).replace(/\{localePrefix\}/g, localePrefix).replace(/\{locale\}/g, encodeURIComponent(locale));
    if (/^https?:\/\//i.test(filled)) return filled;
    path = ('/' + filled).replace(/\/{2,}/g, '/');
  } else {
    // Older installs: a preview URL whose path holds {slug} (and no {token}) was used as the page address.
    const preview = ct.previewUrl?.trim();
    const p = preview ? preview.replace(/^https?:\/\/[^/?#]*/i, '').replace(/[?#].*$/, '') || '/' : '';
    if (p.includes('{slug}') && !p.includes('{token}')) path = p.replace(/\{slug\}/g, s).replace(/\{locale\}/g, encodeURIComponent(locale));
  }
  return base + (path ?? `${localePrefix}/${typePath(ct.name)}/${s}`);
}

/**
 * Live Preview address: the website's /api/draft route, which checks the token, turns on draft
 * mode and shows the page ({token}, {slug} and {locale} are filled in by LivePreviewPane).
 * Null until a website address is set on the SEO page.
 */
export function livePreviewTemplate(site: SiteAddress | null, contentTypeName: string): string | null {
  if (!site?.websiteUrlSet) return null;
  return `${site.websiteUrl.replace(/\/+$/, '')}/api/draft?token={token}&slug={slug}&locale={locale}&type=${encodeURIComponent(typePath(contentTypeName))}`;
}
