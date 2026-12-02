'use client';

import { useTranslations } from 'use-intl';
import { ExternalLink } from 'lucide-react';
import { cn } from '@/lib/utils';
import { entryAddress, type SiteAddress } from '@/lib/site-address';

/** Mirrors PAGE_PATH_SHAPE in backend/src/common/entry-url.ts. */
export const isPagePath = (v: string) => !v.trim() || /^\/[^\s?#]*$/.test(v.trim());

/**
 * A pasted full link keeps only its path ("https://site.com/about-us" → "/about-us"), so the
 * page follows the website address when that changes. Spaces go; a missing leading slash is added.
 */
export function toPagePath(raw: string): string {
  let v = raw.trim();
  if (!v) return '';
  if (/^https?:\/\//i.test(v)) {
    try {
      v = new URL(v).pathname;
    } catch {
      /* left as typed; the check below flags it */
    }
  }
  v = v.replace(/\s+/g, '');
  return v.startsWith('/') ? v : `/${v}`;
}

interface UrlType { name: string; urlPattern?: string | null; previewUrl?: string | null }

/**
 * The page's own address on the website, typed by hand ("/about-us"), stored as `seo.path`.
 * The website address from the SEO page goes in front of it. Empty: the content type's URL pattern.
 */
export function PageUrlField({ site, contentType, slug, locale, value, onChange }: {
  site: SiteAddress | null;
  contentType: UrlType | null | undefined;
  slug: string;
  locale: string;
  value: string;
  onChange: (path: string) => void;
}) {
  const t = useTranslations('entryEditor');
  const ok = isPagePath(value);
  const base = site?.websiteUrl.replace(/\/+$/, '') ?? '';
  // An empty slug shows as "…" (entryAddress would encode it).
  const fallback = site && contentType ? entryAddress(site, contentType, slug || '…', locale).replace(/%E2%80%A6/g, '…') : '';
  const fallbackPath = fallback.startsWith(base) ? fallback.slice(base.length) || '/' : fallback;
  const full = !site ? '' : value.trim() && ok ? base + value.trim() : fallback;

  return (
    <div className="mt-1.5 space-y-1" data-testid="page-url-field">
      <label htmlFor="page-url" className="text-[11px] font-medium text-muted-foreground">{t('slug.pageUrl')}</label>
      <div className={cn('flex items-stretch overflow-hidden rounded-md border border-input bg-background font-mono text-xs focus-within:ring-1 focus-within:ring-ring',
        !ok && 'border-destructive focus-within:ring-destructive')}>
        <span className="flex max-w-[45%] shrink-0 items-center truncate border-r border-input bg-muted/40 px-2.5 text-muted-foreground" title={base}>
          {base || '…'}
        </span>
        <input
          id="page-url"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onBlur={(e) => onChange(toPagePath(e.target.value))}
          onPaste={(e) => {
            const text = e.clipboardData.getData('text');
            if (/^https?:\/\//i.test(text.trim())) {
              e.preventDefault();
              onChange(toPagePath(text));
            }
          }}
          placeholder={fallbackPath || '/'}
          maxLength={500}
          spellCheck={false}
          aria-invalid={!ok}
          data-testid="page-url"
          className="min-w-0 flex-1 bg-transparent px-2.5 py-1.5 outline-none placeholder:text-muted-foreground/60"
        />
        {full && ok && (
          <a href={full} target="_blank" rel="noopener noreferrer" title={t('slug.pageUrlOpen')} aria-label={t('slug.pageUrlOpen')}
            className="flex shrink-0 items-center border-l border-input px-2.5 text-muted-foreground hover:bg-muted/40 hover:text-foreground">
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        )}
      </div>
      {ok ? (
        <p className="truncate text-[11px] text-muted-foreground" data-testid="page-address" title={full}>
          {value.trim() ? full : t('slug.pageUrlEmpty', { address: full || '…' })}
        </p>
      ) : (
        <p className="text-[11px] text-destructive">{t('slug.pageUrlInvalid')}</p>
      )}
    </div>
  );
}
