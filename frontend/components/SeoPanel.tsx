'use client';

import { useMemo, useState } from 'react';
import { useTranslations } from 'use-intl';
import { Check, ChevronDown, ChevronRight, Share2, X } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { FoldPanel } from '@/components/FoldPanel';
import { MediaPickerModal } from '@/components/MediaPickerModal';
import { cn } from '@/lib/utils';

/** What an entry stores in `seo` — mirrors SeoDto in backend/src/entries/dto/create-entry.dto.ts. */
export interface EntrySeo {
  title?: string;
  description?: string;
  image?: string;
  noIndex?: boolean;
  noFollow?: boolean;
  noSitemap?: boolean;
  canonical?: string;
  /** The page's own path on the website ("/about-us"), set under the slug. */
  path?: string;
  /** The phrase the page should rank for: drives the checks below and the site audit. */
  focusKeyword?: string;
  ogTitle?: string;
  ogDescription?: string;
  ogImage?: string;
  twitterTitle?: string;
  twitterDescription?: string;
  twitterImage?: string;
  twitterCard?: 'summary' | 'summary_large_image';
}

const TEXT_KEYS = ['title', 'description', 'focusKeyword', 'image', 'canonical', 'path', 'ogTitle', 'ogDescription', 'ogImage', 'twitterTitle', 'twitterDescription', 'twitterImage'] as const;

/** What Save sends: trimmed, empty values left out; null when nothing is set. */
export function cleanSeo(v: EntrySeo | null | undefined): EntrySeo | null {
  if (!v) return null;
  const out: EntrySeo = {};
  for (const k of TEXT_KEYS) {
    const s = typeof v[k] === 'string' ? v[k]!.trim() : '';
    if (s) out[k] = s;
  }
  if (v.noIndex) out.noIndex = true;
  if (v.noFollow) out.noFollow = true;
  if (v.noSitemap) out.noSitemap = true;
  if (v.twitterCard) out.twitterCard = v.twitterCard;
  return Object.keys(out).length ? out : null;
}

// Same fallbacks the API's /api/seo/head uses (backend/src/seo/seo-head.ts).
const TITLE_FIELDS = ['title', 'name', 'heading', 'headline'];
const DESCRIPTION_FIELDS = ['description', 'excerpt', 'summary', 'meta_description', 'intro', 'subtitle'];
const plain = (v: unknown) => (typeof v === 'string' ? v.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim() : '');
const firstText = (data: Record<string, unknown> | undefined, fields: string[]) => {
  for (const f of fields) { const t = plain(data?.[f]); if (t) return t; }
  return '';
};

/** Every piece of text in the entry (nested groups, repeaters and sections included), as one plain string. */
function allText(v: unknown, out: string[] = []): string[] {
  if (typeof v === 'string') { const t = plain(v); if (t && !/^(https?:)?\/\//.test(t)) out.push(t); }
  else if (Array.isArray(v)) v.forEach((x) => allText(x, out));
  else if (v && typeof v === 'object') Object.entries(v).forEach(([k, x]) => { if (!k.startsWith('_')) allText(x, out); });
  return out;
}
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const slugify = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '');

const textareaCls = 'flex w-full rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring resize-none';

function Counter({ count, range: [min, max] }: { count: number; range: [number, number] }) {
  const t = useTranslations('entryEditor');
  const tone = count === 0 ? 'text-muted-foreground' : count < min || count > max ? 'text-amber-500' : 'text-emerald-500';
  return <p className={cn('text-[10px]', tone)}>{t('seo.charRange', { count, min, max })}</p>;
}

/**
 * The entry editor's SEO section: search result (title, description, image),
 * a Google-style preview, social sharing (Open Graph / X) and indexing options.
 */
export function SeoPanel({ value, onChange, data, pageUrl, slug }: {
  value: EntrySeo;
  onChange: (next: EntrySeo) => void;
  /** The entry's fields, for the fallbacks shown as placeholders. */
  data?: Record<string, unknown>;
  /** Where the page lives on the website (from the content type's URL pattern). */
  pageUrl?: string | null;
  /** The entry's slug, for the focus keyword's address check. */
  slug?: string;
}) {
  const t = useTranslations('entryEditor');
  const [open, setOpen] = useState(false);
  const [socialOpen, setSocialOpen] = useState(false);
  const set = <K extends keyof EntrySeo>(k: K) => (v: EntrySeo[K]) => onChange({ ...value, [k]: v });
  const fallbackTitle = firstText(data, TITLE_FIELDS);
  const fallbackDescription = firstText(data, DESCRIPTION_FIELDS);
  const shownTitle = value.title?.trim() || fallbackTitle;
  const shownDescription = value.description?.trim() || fallbackDescription;
  const customized = !!cleanSeo(value);
  const keyword = norm(value.focusKeyword ?? '');
  const keywordChecks = useMemo(() => {
    if (!keyword) return null;
    const body = norm(allText(data).join(' '));
    const uses = body ? (body.match(new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRe(keyword)}(?=$|[^\\p{L}\\p{N}])`, 'gu')) ?? []).length : 0;
    const kSlug = slugify(keyword);
    return [
      { key: 'kwTitle', ok: norm(shownTitle).includes(keyword) },
      { key: 'kwDescription', ok: norm(shownDescription).includes(keyword) },
      { key: 'kwUrl', ok: !!kSlug && (slug ?? '').toLowerCase().includes(kSlug) },
      { key: 'kwContent', ok: uses > 0, count: uses },
    ];
  }, [keyword, data, shownTitle, shownDescription, slug]);
  const socialSet = !!(value.ogTitle || value.ogDescription || value.ogImage || value.twitterTitle || value.twitterDescription || value.twitterImage || value.twitterCard);

  const text = (k: 'canonical' | 'ogTitle' | 'ogDescription' | 'twitterTitle' | 'twitterDescription', placeholder: string, multiline = false) => (
    <div className="space-y-1.5">
      <Label htmlFor={`seo-${k}`} className="text-xs">{t(`seo.${k}`)}</Label>
      {multiline ? (
        <textarea id={`seo-${k}`} rows={2} className={textareaCls} placeholder={placeholder} value={value[k] ?? ''} onChange={(e) => set(k)(e.target.value)} />
      ) : (
        <Input id={`seo-${k}`} placeholder={placeholder} value={value[k] ?? ''} onChange={(e) => set(k)(e.target.value)} />
      )}
    </div>
  );
  const image = (k: 'image' | 'ogImage' | 'twitterImage') => (
    <div className="space-y-1.5">
      <Label className="text-xs">{t(`seo.${k}`)}</Label>
      <MediaPickerModal value={value[k] ? { url: value[k]!, alt: '' } : null} onChange={(v) => set(k)(v?.url ?? '')} />
    </div>
  );

  return (
    <div data-testid="seo-panel">
      {/* The section heading is the toggle: SEO, "customized" once anything is set, and the arrow. */}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="group flex w-full items-center gap-2 border-b border-foreground/15 pb-2 pt-3 text-left"
        data-testid="seo-toggle"
      >
        <span className="text-base font-semibold text-foreground">{t('seo.heading')}</span>
        {customized && <span className="rounded bg-blue-500/15 px-1.5 py-0.5 text-[10px] text-blue-400">{t('seo.customized')}</span>}
        <ChevronDown className={cn('ml-auto h-4 w-4 text-muted-foreground transition-transform duration-200 group-hover:text-foreground', open && 'rotate-180')} />
      </button>

      <FoldPanel open={open} lazy>
        <div className="mt-3 space-y-4 rounded-md border border-border bg-muted/20 p-4">
          {/* Search result preview */}
          <div className="rounded-md border bg-background px-3 py-2.5" data-testid="seo-preview">
            <p className="mb-1 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">{t('seo.previewLabel')}</p>
            <p className="truncate text-xs text-emerald-700 dark:text-emerald-400">{value.canonical?.trim() || pageUrl || '—'}</p>
            <p className="truncate text-base text-blue-700 dark:text-blue-400">{shownTitle || t('seo.noTitle')}</p>
            <p className="line-clamp-2 text-xs text-muted-foreground">{shownDescription || t('seo.noDescription')}</p>
            {value.noIndex && <p className="mt-1 text-[10px] font-medium text-amber-500">{t('seo.hiddenFromSearch')}</p>}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="seo-title" className="text-xs">{t('seo.title')}</Label>
              <Input id="seo-title" placeholder={fallbackTitle || t('seo.titlePlaceholder')} value={value.title ?? ''} onChange={(e) => set('title')(e.target.value)} maxLength={300} />
              <Counter count={(value.title ?? '').trim().length} range={[30, 60]} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="seo-focusKeyword" className="text-xs">{t('seo.focusKeyword')}</Label>
              <Input id="seo-focusKeyword" placeholder={t('seo.focusKeywordPlaceholder')} value={value.focusKeyword ?? ''} onChange={(e) => set('focusKeyword')(e.target.value)} maxLength={100} />
              {!keywordChecks && <p className="text-[10px] text-muted-foreground">{t('seo.focusKeywordHint')}</p>}
            </div>
          </div>
          {keywordChecks && (
            <div className="-mt-2 space-y-1.5 rounded-md border border-border/70 bg-background/40 px-3 py-2.5" data-testid="seo-keyword-checks">
              <p className="text-xs font-medium text-foreground">
                {t('seo.kwHeading', { found: keywordChecks.filter((c) => c.ok).length, total: keywordChecks.length })}
              </p>
              <ul className="grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-2">
                {keywordChecks.map((c) => (
                  <li key={c.key} className={cn('flex items-center gap-1.5 text-[11px]', c.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400')} data-ok={c.ok}>
                    {c.ok ? <Check className="h-3 w-3 shrink-0" /> : <X className="h-3 w-3 shrink-0" />}
                    {c.key === 'kwContent' ? t('seo.kwContent', { count: c.count ?? 0 }) : t(`seo.${c.key}${c.ok ? 'Found' : 'Missing'}`)}
                  </li>
                ))}
              </ul>
              <p className="text-[10px] text-muted-foreground">{t('seo.kwHint')}</p>
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="seo-desc" className="text-xs">{t('seo.description')}</Label>
            <textarea id="seo-desc" rows={3} className={textareaCls} placeholder={fallbackDescription || t('seo.descriptionPlaceholder')} value={value.description ?? ''} onChange={(e) => set('description')(e.target.value)} maxLength={1000} />
            <Counter count={(value.description ?? '').trim().length} range={[70, 160]} />
          </div>

          {image('image')}

          {text('canonical', pageUrl || t('seo.canonicalPlaceholder'))}
          <p className="-mt-2 text-[10px] text-muted-foreground">{t('seo.canonicalHint')}</p>

          <div className="space-y-2">
            <label className="flex cursor-pointer select-none items-center gap-2.5">
              <input type="checkbox" checked={!!value.noIndex} onChange={(e) => set('noIndex')(e.target.checked)} className="h-4 w-4 rounded border border-input" />
              <span className="text-xs text-foreground">{t('seo.noIndex')}</span>
            </label>
            <label className="flex cursor-pointer select-none items-center gap-2.5">
              <input type="checkbox" checked={!!value.noFollow || !!value.noIndex} disabled={!!value.noIndex} onChange={(e) => set('noFollow')(e.target.checked)} className="h-4 w-4 rounded border border-input" />
              <span className="text-xs text-foreground">{t('seo.noFollow')}</span>
            </label>
            <label className="flex cursor-pointer select-none items-center gap-2.5">
              <input type="checkbox" checked={!!value.noSitemap || !!value.noIndex} disabled={!!value.noIndex} onChange={(e) => set('noSitemap')(e.target.checked)} className="h-4 w-4 rounded border border-input" />
              <span className="text-xs text-foreground">{t('seo.noSitemap')}</span>
            </label>
          </div>

          {/* Social sharing */}
          <div className="rounded-md border border-border">
            <button type="button" onClick={() => setSocialOpen((v) => !v)} className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs font-medium text-muted-foreground hover:text-foreground">
              <Share2 className="h-3.5 w-3.5" />
              {t('seo.social')}
              {socialSet && <span className="rounded bg-blue-500/15 px-1.5 py-0.5 text-[10px] text-blue-400">{t('seo.customized')}</span>}
              <ChevronRight className={cn('ml-auto h-3.5 w-3.5 transition-transform', socialOpen && 'rotate-90')} />
            </button>
            <FoldPanel open={socialOpen} lazy>
              <div className="space-y-3 border-t px-3 py-3">
                <p className="text-[10px] text-muted-foreground">{t('seo.socialHint')}</p>
                {text('ogTitle', shownTitle || t('seo.titlePlaceholder'))}
                {text('ogDescription', shownDescription || t('seo.descriptionPlaceholder'), true)}
                {image('ogImage')}
                <div className="border-t pt-3" />
                {text('twitterTitle', value.ogTitle?.trim() || shownTitle || t('seo.titlePlaceholder'))}
                {text('twitterDescription', value.ogDescription?.trim() || shownDescription || t('seo.descriptionPlaceholder'), true)}
                {image('twitterImage')}
                <div className="space-y-1.5">
                  <Label htmlFor="seo-twitterCard" className="text-xs">{t('seo.twitterCard')}</Label>
                  <select
                    id="seo-twitterCard"
                    value={value.twitterCard ?? ''}
                    onChange={(e) => set('twitterCard')((e.target.value || undefined) as EntrySeo['twitterCard'])}
                    className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
                  >
                    <option value="">{t('seo.twitterCardAuto')}</option>
                    <option value="summary_large_image">{t('seo.twitterCardLarge')}</option>
                    <option value="summary">{t('seo.twitterCardSmall')}</option>
                  </select>
                </div>
              </div>
            </FoldPanel>
          </div>
        </div>
      </FoldPanel>
    </div>
  );
}
