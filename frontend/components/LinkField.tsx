'use client';

import { useEffect, useRef, useState } from 'react';
import { ExternalLink, Link2, Loader2, Pencil, Plus, Search, X } from 'lucide-react';
import { useTranslations } from 'use-intl';
import api from '@/lib/axios';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { asLink, isValidLinkUrl, LINK_TITLE_MAX, type LinkValue } from '@/lib/link';
import { entryAddress, useSiteAddress, type SiteAddress } from '@/lib/site-address';
import { cn } from '@/lib/utils';

interface EntryRow {
  id: number;
  slug: string;
  locale: string;
  status?: string;
  data?: Record<string, unknown>;
  seo?: { path?: string | null } | null;
  contentType?: { name: string; displayName?: string | null; urlPattern?: string | null; previewUrl?: string | null };
}

const LIMIT = 20;

/** An entry's name in the list: its title-like text, else its slug. */
function entryTitle(e: EntryRow): string {
  const d = e.data ?? {};
  for (const k of ['title', 'name', 'heading', 'label', 'question']) {
    const v = d[k];
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  return e.slug;
}

/**
 * The address a link to the entry gets: a path on the website (`/blog/my-post`), so it keeps
 * working on other copies of the site; an absolute URL only when the URL pattern makes one.
 */
function entryLinkUrl(e: EntryRow, site: SiteAddress | null): string {
  if (!e.contentType) return `/${e.slug}`;
  return entryAddress({ websiteUrl: '', websiteUrlSet: false, defaultLocale: site?.defaultLocale ?? '' }, e.contentType, e.slug, e.locale, e.seo?.path) || '/';
}

interface Props {
  value: unknown;
  onChange: (value: LinkValue | null) => void;
  error?: boolean;
}

/** A link field: shows the link, and edits it in a dialog with a search of the site's pages (like ACF's Link). */
export function LinkField({ value, onChange, error }: Props) {
  const t = useTranslations('entryEditor');
  const link = asLink(value);
  const [open, setOpen] = useState(false);

  return (
    <>
      {link ? (
        <div className={cn('flex items-center gap-3 rounded-md border bg-background px-3 py-2', error && 'border-destructive')} data-testid="link-field">
          <Link2 className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <button type="button" onClick={() => setOpen(true)} className="min-w-0 flex-1 text-left outline-none focus-visible:underline">
            <span className="block truncate text-sm font-medium">{link.title?.trim() || link.url}</span>
            <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
              <span className="truncate font-mono">{link.url}</span>
              {link.target === '_blank' && (
                <span className="flex shrink-0 items-center gap-0.5" title={t('link.opensNewTab')}>
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  <span className="sr-only sm:not-sr-only">{t('link.newTabShort')}</span>
                </span>
              )}
            </span>
          </button>
          <Button type="button" variant="ghost" size="icon-xs" onClick={() => setOpen(true)} title={t('link.edit')} aria-label={t('link.edit')}>
            <Pencil className="h-3.5 w-3.5" />
          </Button>
          <Button type="button" variant="ghost" size="icon-xs" onClick={() => onChange(null)} title={t('link.remove')} aria-label={t('link.remove')}
            className="text-muted-foreground hover:text-destructive">
            <X className="h-3.5 w-3.5" />
          </Button>
        </div>
      ) : (
        <button type="button" onClick={() => setOpen(true)} data-testid="link-field-add"
          className={cn('flex h-9 w-full items-center gap-2 rounded-md border border-dashed px-3 text-sm text-muted-foreground transition-colors hover:border-foreground/40 hover:text-foreground',
            error && 'border-destructive')}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          {t('link.add')}
        </button>
      )}
      {open && <LinkDialog initial={link} onClose={() => setOpen(false)} onSave={(next) => { onChange(next); setOpen(false); }} />}
    </>
  );
}

function LinkDialog({ initial, onClose, onSave }: { initial: LinkValue | null; onClose: () => void; onSave: (link: LinkValue) => void }) {
  const t = useTranslations('entryEditor');
  const site = useSiteAddress();
  const [url, setUrl] = useState(initial?.url ?? '');
  const [title, setTitle] = useState(initial?.title ?? '');
  const [newTab, setNewTab] = useState(initial?.target === '_blank');
  const [touched, setTouched] = useState(false);
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<EntryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const urlRef = useRef<HTMLInputElement>(null);

  // Recent pages first; the search as the editor types (debounced, stale answers dropped).
  useEffect(() => {
    const term = q.trim();
    let alive = true;
    setLoading(true);
    const id = setTimeout(() => {
      api.get('/entries', { params: term ? { search: term, limit: LIMIT } : { sort: 'recent', limit: LIMIT } })
        .then((r) => { if (alive) setRows(r.data?.data ?? []); })
        .catch(() => { if (alive) setRows([]); })
        .finally(() => { if (alive) setLoading(false); });
    }, term ? 250 : 0);
    return () => { alive = false; clearTimeout(id); };
  }, [q]);

  const trimmed = url.trim();
  const valid = isValidLinkUrl(trimmed);
  const showError = touched && trimmed !== '' && !valid;
  const locales = new Set(rows.map((r) => r.locale));

  const pick = (row: EntryRow) => {
    setUrl(entryLinkUrl(row, site));
    if (!title.trim()) setTitle(entryTitle(row));
    setTouched(true);
  };

  const save = () => {
    setTouched(true);
    if (!valid) { urlRef.current?.focus(); return; }
    const text = title.trim();
    onSave({ url: trimmed, ...(text ? { title: text.slice(0, LINK_TITLE_MAX) } : {}), ...(newTab ? { target: '_blank' as const } : {}) });
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="flex max-h-[90vh] flex-col gap-0 p-0 sm:max-w-lg" data-testid="link-dialog">
        <DialogHeader className="px-6 pt-6 pb-4">
          <DialogTitle>{initial ? t('link.editTitle') : t('link.addTitle')}</DialogTitle>
          <DialogDescription>{t('link.description')}</DialogDescription>
        </DialogHeader>

        {/* Enter submits from the text boxes, without submitting the page's own form. */}
        <div className="space-y-4 px-6 pb-4" onKeyDown={(e) => { if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') { e.preventDefault(); save(); } }}>
          <div className="space-y-1.5">
            <Label htmlFor="link-url">{t('link.url')}</Label>
            <Input id="link-url" ref={urlRef} value={url} autoFocus onChange={(e) => setUrl(e.target.value)} onBlur={() => setTouched(true)}
              placeholder={t('link.urlPlaceholder')} aria-invalid={showError} className="font-mono text-sm" />
            {showError && <p className="text-xs text-destructive">{t('link.urlInvalid')}</p>}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="link-text">{t('link.text')}</Label>
            <Input id="link-text" value={title} maxLength={LINK_TITLE_MAX} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <label className="flex w-fit cursor-pointer items-center gap-2 text-sm">
            <Checkbox checked={newTab} onCheckedChange={(c) => setNewTab(c === true)} />
            {t('link.newTab')}
          </label>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-2 border-t bg-muted/30 px-6 py-4">
          <p className="text-sm font-medium">{t('link.existing')}</p>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('link.search')} className="bg-background pl-9"
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); if (rows[0]) pick(rows[0]); } }} />
          </div>
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            {loading && <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />}
            {q.trim() ? (!loading && rows.length === 0 ? t('link.noResults') : t('link.results')) : t('link.recent')}
          </p>
          <ul className="-mx-2 min-h-24 flex-1 overflow-y-auto sm:max-h-64" data-testid="link-results">
            {rows.map((row) => {
              const address = entryLinkUrl(row, site);
              const chosen = address === trimmed;
              return (
                <li key={row.id}>
                  <button type="button" onClick={() => pick(row)} aria-pressed={chosen}
                    className={cn('flex w-full items-center gap-3 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-background',
                      chosen && 'bg-background ring-1 ring-primary/40')}>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm">{entryTitle(row)}</span>
                      <span className="block truncate font-mono text-xs text-muted-foreground">{address}</span>
                    </span>
                    <span className="flex shrink-0 flex-col items-end gap-0.5 text-xs text-muted-foreground">
                      <span>{row.contentType?.displayName || row.contentType?.name}</span>
                      {(locales.size > 1 || (row.status && row.status !== 'published')) && (
                        <span className="text-[10px] uppercase tracking-wide">
                          {[locales.size > 1 ? row.locale : '', row.status && row.status !== 'published' ? t(`link.status.${row.status === 'draft' ? 'draft' : 'other'}`) : ''].filter(Boolean).join(' · ')}
                        </span>
                      )}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>

        <DialogFooter className="border-t px-6 py-4">
          <Button type="button" variant="outline" onClick={onClose}>{t('link.cancel')}</Button>
          <Button type="button" onClick={save} disabled={!trimmed}>{initial ? t('link.update') : t('link.insert')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
