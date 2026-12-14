'use client';

import { useState } from 'react';
import { useTranslations } from 'use-intl';
import { ChevronDown } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';

/** Mirrors backend/src/common/entry-url.ts. */
const PLACEHOLDERS = ['{slug}', '{locale}', '{localePrefix}'];
const JSON_LD_VARIABLES = ['title', 'description', 'image', 'url', 'locale', 'slug', 'createdAt', 'updatedAt', 'site.url', 'site.name'];

export function isUrlPattern(v: string): boolean {
  const s = v.trim();
  if (!s) return true;
  if (!/^((\/|\{localePrefix\})\S*|https?:\/\/\S+)$/i.test(s) || /[?#]/.test(s)) return false;
  if ((s.match(/^https?:\/\/[^/]*/i)?.[0] ?? '').includes('{')) return false;
  return (s.match(/\{[^}]*\}/g) ?? []).every((p) => PLACEHOLDERS.includes(p));
}

/** '' when fine, otherwise why the template can't be saved. */
export function jsonLdProblem(v: string): string {
  const s = v.trim();
  if (!s) return '';
  try {
    const parsed = JSON.parse(s);
    if (!parsed || typeof parsed !== 'object') return 'object';
  } catch {
    return 'json';
  }
  const bad = [...s.matchAll(/\{\{\s*([\w.]+)\s*\}\}/g)].map((m) => m[1])
    .find((n) => !JSON_LD_VARIABLES.includes(n) && !/^data\.[a-z0-9_]+(\.[a-z0-9_]+)*$/i.test(n));
  return bad ? `placeholder:${bad}` : '';
}

const org = { '@type': 'Organization', name: '{{site.name}}', url: '{{site.url}}' };
const PRESETS: Record<string, object> = {
  Article: {
    '@context': 'https://schema.org', '@type': 'Article', headline: '{{title}}', description: '{{description}}', image: '{{image}}',
    url: '{{url}}', datePublished: '{{createdAt}}', dateModified: '{{updatedAt}}', inLanguage: '{{locale}}', publisher: org,
  },
  WebPage: {
    '@context': 'https://schema.org', '@type': 'WebPage', name: '{{title}}', description: '{{description}}', url: '{{url}}',
    inLanguage: '{{locale}}', isPartOf: { '@type': 'WebSite', name: '{{site.name}}', url: '{{site.url}}' },
  },
  Event: {
    '@context': 'https://schema.org', '@type': 'Event', name: '{{title}}', description: '{{description}}', image: '{{image}}', url: '{{url}}',
    startDate: '{{data.start_date}}', endDate: '{{data.end_date}}', location: { '@type': 'Place', name: '{{data.location}}' }, organizer: org,
  },
  Product: {
    '@context': 'https://schema.org', '@type': 'Product', name: '{{title}}', description: '{{description}}', image: '{{image}}', url: '{{url}}',
    offers: { '@type': 'Offer', price: '{{data.price}}', priceCurrency: 'USD', url: '{{url}}' },
  },
};

const code = 'rounded bg-muted px-1 py-0.5 font-mono text-[11px]';

/**
 * The reserved slugs typed in the editor ("blog, contact /faqs") as the API takes them:
 * a list, null when empty, undefined when one of them isn't a slug. Mirrors the backend's
 * common/reserved-slugs.ts normalizeReservedSlugs.
 */
export function reservedSlugList(text: string): string[] | null | undefined {
  const slugs = text.split(/[\s,]+/).map((s) => s.trim().toLowerCase().replace(/^\/+|\/+$/g, '')).filter(Boolean);
  if (slugs.some((s) => s.length > 200 || !/^[a-z0-9]+(?:[-_][a-z0-9]+)*$/.test(s))) return undefined;
  return slugs.length ? [...new Set(slugs)] : null;
}

/** Content type editor: where its entries live on the site, sitemap, and the JSON-LD template. */
export function SeoTypeSettings({ urlPattern, onUrlPattern, reservedSlugs, onReservedSlugs, inSitemap, onInSitemap, jsonLd, onJsonLd, typePath }: {
  urlPattern: string;
  onUrlPattern: (v: string) => void;
  /** Slugs entries may not take, as typed: separated by commas or spaces (see `reservedSlugList`). */
  reservedSlugs: string;
  onReservedSlugs: (v: string) => void;
  inSitemap: boolean;
  onInSitemap: (v: boolean) => void;
  jsonLd: string;
  onJsonLd: (v: string) => void;
  /** The type's API path ("blog-post"), for the default address shown as a placeholder. */
  typePath: string;
}) {
  const t = useTranslations('contentTypes');
  const patternOk = isUrlPattern(urlPattern);
  const sample = (urlPattern.trim() || `{localePrefix}/${typePath || 'type'}/{slug}`)
    .replace(/\{slug\}/g, 'my-first-post').replace(/\{localePrefix\}/g, '').replace(/\{locale\}/g, 'en');
  const ldProblem = jsonLdProblem(jsonLd);
  // Closed by default to keep the editor short; a problem keeps it open so the message is seen.
  const [opened, setOpened] = useState(false);
  const reservedOk = reservedSlugList(reservedSlugs) !== undefined;
  const hasProblem = !patternOk || !reservedOk || !!ldProblem;
  const open = opened || hasProblem;
  const shownPattern = urlPattern.trim() || `/${typePath || 'type'}/{slug}`;

  return (
    <div className="rounded-md border" data-testid="seo-type-settings">
      <button type="button" onClick={() => setOpened(!open)} disabled={hasProblem}
        aria-expanded={open} aria-controls="seo-type-settings-body" data-testid="seo-type-settings-toggle"
        className="flex w-full items-start gap-3 p-4 text-left disabled:cursor-default">
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium">{t('seo.title')}</span>
          {open ? (
            <span className="block text-xs text-muted-foreground">{t('seo.description')}</span>
          ) : (
            <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground" data-testid="seo-type-settings-summary">
              <code className={code}>{shownPattern}</code>
              <span>· {inSitemap ? t('seo.summaryInSitemap') : t('seo.summaryNotInSitemap')}</span>
              {jsonLd.trim() && <span>· JSON-LD</span>}
            </span>
          )}
        </span>
        <ChevronDown className={cn('mt-0.5 h-4 w-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')} />
      </button>

      {open && (
      <div id="seo-type-settings-body" className="space-y-4 border-t px-4 pb-4 pt-4">

      <div className="space-y-1.5">
        <Label htmlFor="url-pattern">{t('seo.urlPattern')}</Label>
        <Input
          id="url-pattern"
          value={urlPattern}
          onChange={(e) => onUrlPattern(e.target.value)}
          placeholder={`/${typePath || 'blog'}/{slug}`}
          aria-invalid={!patternOk}
          maxLength={500}
          className={cn('font-mono text-xs', !patternOk && 'border-destructive focus-visible:ring-destructive')}
        />
        {patternOk ? (
          <p className="text-xs text-muted-foreground">
            {t('seo.urlPatternHint')}{' '}
            {PLACEHOLDERS.map((p) => <code key={p} className={cn(code, 'mr-1')}>{p}</code>)}
            <br />
            {t('seo.urlPatternExample')} <code className={code}>{sample.startsWith('http') ? sample : (`/${sample}`).replace(/\/{2,}/g, '/')}</code>
            {!urlPattern.trim() && <> · {t('seo.urlPatternDefault')}</>}
          </p>
        ) : (
          <p className="text-xs text-destructive">{t('seo.urlPatternInvalid')}</p>
        )}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="reserved-slugs">{t('seo.reservedSlugs')}</Label>
        <Input
          id="reserved-slugs"
          value={reservedSlugs}
          onChange={(e) => onReservedSlugs(e.target.value)}
          placeholder="blog, contact"
          aria-invalid={!reservedOk}
          className={cn('font-mono text-xs', !reservedOk && 'border-destructive focus-visible:ring-destructive')}
          data-testid="reserved-slugs"
        />
        <p className={cn('text-xs', reservedOk ? 'text-muted-foreground' : 'text-destructive')}>
          {reservedOk ? t('seo.reservedSlugsHint') : t('seo.reservedSlugsInvalid')}
        </p>
      </div>

      <label className="flex cursor-pointer select-none items-start gap-2.5">
        <input type="checkbox" checked={inSitemap} onChange={(e) => onInSitemap(e.target.checked)} className="mt-0.5 h-4 w-4 rounded border border-input" />
        <span>
          <span className="block text-sm">{t('seo.inSitemap')}</span>
          <span className="block text-xs text-muted-foreground">{t('seo.inSitemapHint')}</span>
        </span>
      </label>

      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Label htmlFor="json-ld">{t('seo.jsonLd')}</Label>
          <div className="flex flex-wrap gap-1">
            {Object.keys(PRESETS).map((name) => (
              <button key={name} type="button" onClick={() => onJsonLd(JSON.stringify(PRESETS[name], null, 2))}
                className="rounded border px-2 py-0.5 text-[11px] text-muted-foreground hover:bg-muted/40 hover:text-foreground">
                {name}
              </button>
            ))}
          </div>
        </div>
        <textarea
          id="json-ld"
          rows={jsonLd.trim() ? 10 : 3}
          value={jsonLd}
          onChange={(e) => onJsonLd(e.target.value)}
          spellCheck={false}
          placeholder={t('seo.jsonLdPlaceholder')}
          aria-invalid={!!ldProblem}
          className={cn('flex w-full rounded-md border border-input bg-background px-3 py-2 font-mono text-xs shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
            ldProblem && 'border-destructive')}
        />
        {ldProblem ? (
          <p className="text-xs text-destructive">
            {ldProblem === 'json' ? t('seo.jsonLdInvalid') : ldProblem === 'object' ? t('seo.jsonLdObject') : t('seo.jsonLdPlaceholderUnknown', { name: ldProblem.slice(12) })}
          </p>
        ) : (
          <p className="text-xs text-muted-foreground">
            {t('seo.jsonLdHint')}{' '}
            {JSON_LD_VARIABLES.map((v) => <code key={v} className={cn(code, 'mr-1')}>{`{{${v}}}`}</code>)}
            <code className={code}>{'{{data.<field>}}'}</code>
          </p>
        )}
      </div>
      </div>
      )}
    </div>
  );
}
