'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'use-intl';
import { CornerDownLeft, FileText, Image as ImageIcon, Loader2, Search } from 'lucide-react';

type Icon = React.ComponentType<{ className?: string }>;
import api from '@/lib/axios';
import { useAccess } from '@/lib/use-access';
import { cn } from '@/lib/utils';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';

/** An admin page the search can jump to (the sidebar's items, already filtered by access). */
export interface SearchPage { href: string; label: string; icon: Icon }

interface EntryHit {
  id: number;
  slug: string;
  status: string;
  locale?: string | null;
  data?: Record<string, unknown> | null;
  contentType?: { name: string; displayName?: string | null } | null;
}
interface MediaHit { filename: string; originalName: string; url: string; mimetype: string }

type Result =
  | { kind: 'page'; key: string; href: string; label: string; icon: Icon }
  | { kind: 'entry'; key: string; href: string; label: string; sub: string; status: string }
  | { kind: 'media'; key: string; href: string; label: string; sub: string; thumb: string | null };

const ENTRY_LIMIT = 6;
// Same names as the Pages list (entries' "stages" or the common statuses).
const STATUS_KEYS: Record<string, { entries?: string; common?: string }> = {
  published: { entries: 'stages.production' },
  staging: { entries: 'stages.staging' },
  pending_review: { entries: 'stages.pendingReview' },
  draft: { common: 'statuses.draft' },
  archived: { common: 'statuses.archived' },
};
const MEDIA_LIMIT = 5;

/** A readable name for an entry: its title-like field, else the first short text, else the slug. */
function entryLabel(e: EntryHit): string {
  const d = e.data ?? {};
  for (const k of ['title', 'name', 'heading', 'label', 'question']) {
    const v = d[k];
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  const first = Object.values(d).find((v) => typeof v === 'string' && v.trim() && v.length <= 120 && !/[<]/.test(v));
  return typeof first === 'string' ? first.trim() : e.slug;
}

const isMac = () => typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

/** Top-bar search: admin pages, entries and media files. Opens with ⌘K / Ctrl+K. */
export function GlobalSearch({ pages }: { pages: SearchPage[] }) {
  const t = useTranslations('nav');
  const te = useTranslations('entries');
  const tc = useTranslations('common');
  const statusName = (s: string) => {
    const k = STATUS_KEYS[s];
    return k?.entries ? te(k.entries) : k?.common ? tc(k.common) : s.replace('_', ' ');
  };
  const router = useRouter();
  const { canView } = useAccess();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [entries, setEntries] = useState<EntryHit[]>([]);
  const [media, setMedia] = useState<MediaHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [active, setActive] = useState(0);
  const [mac, setMac] = useState(true);
  const listRef = useRef<HTMLDivElement>(null);
  const canEntries = canView('content');
  const canMedia = canView('media');

  useEffect(() => setMac(isMac()), []);

  // ⌘K / Ctrl+K anywhere opens (or closes) the search.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => { if (!open) { setQ(''); setEntries([]); setMedia([]); setActive(0); } }, [open]);

  // Search entries and media as the user types (debounced; stale answers are dropped).
  useEffect(() => {
    const term = q.trim();
    if (!open || term.length < 2) { setEntries([]); setMedia([]); setLoading(false); return; }
    let alive = true;
    setLoading(true);
    const id = setTimeout(async () => {
      const [e, m] = await Promise.all([
        canEntries
          ? api.get('/entries', { params: { search: term, limit: ENTRY_LIMIT } }).then((r) => r.data?.data ?? []).catch(() => [])
          : Promise.resolve([]),
        canMedia
          ? api.get('/media', { params: { search: term, limit: MEDIA_LIMIT, page: 1 } }).then((r) => r.data?.data ?? []).catch(() => [])
          : Promise.resolve([]),
      ]);
      if (!alive) return;
      setEntries(e);
      setMedia(m);
      setLoading(false);
    }, 250);
    return () => { alive = false; clearTimeout(id); };
  }, [q, open, canEntries, canMedia]);

  const results = useMemo<Result[]>(() => {
    const term = q.trim().toLowerCase();
    const pageHits: Result[] = (term ? pages.filter((p) => p.label.toLowerCase().includes(term)) : pages)
      .slice(0, term ? 5 : 8)
      .map((p) => ({ kind: 'page', key: `p:${p.href}`, href: p.href, label: p.label, icon: p.icon }));
    const entryHits: Result[] = entries.map((e) => ({
      kind: 'entry', key: `e:${e.id}`, href: `/pages/${e.id}/edit`, label: entryLabel(e), status: e.status,
      sub: [e.contentType?.displayName || e.contentType?.name, `/${e.slug}`, e.locale?.toUpperCase()].filter(Boolean).join(' · '),
    }));
    const mediaHits: Result[] = media.map((m) => ({
      kind: 'media', key: `m:${m.filename}`, href: `/media?search=${encodeURIComponent(m.originalName || m.filename)}`,
      label: m.originalName || m.filename, sub: m.mimetype, thumb: m.mimetype.startsWith('image/') ? m.url : null,
    }));
    return [...entryHits, ...mediaHits, ...pageHits];
  }, [q, pages, entries, media]);

  useEffect(() => { setActive(0); }, [results.length, q]);
  useEffect(() => {
    listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const go = useCallback((r: Result | undefined) => {
    if (!r) return;
    setOpen(false);
    router.push(r.href);
  }, [router]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => Math.min(i + 1, results.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => Math.max(i - 1, 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); go(results[active]); }
  };

  const term = q.trim();
  const sections: { title: string; kind: Result['kind'] }[] = [
    { title: t('search.entries'), kind: 'entry' },
    { title: t('search.media'), kind: 'media' },
    { title: t('search.pages'), kind: 'page' },
  ];
  const shortcut = mac ? '⌘ K' : 'Ctrl K';

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex h-9 w-9 shrink-0 items-center justify-center gap-2 rounded-md sm:w-full sm:min-w-0 sm:shrink sm:justify-start border border-input bg-muted/40 text-sm text-muted-foreground transition-colors sm:px-3 hover:bg-muted/70 md:max-w-md"
        aria-label={t('search.open')}
        data-testid="global-search"
      >
        <Search className="h-4 w-4 shrink-0" />
        <span className="hidden truncate sm:inline">{t('search.placeholder')}</span>
        <kbd className="ml-auto hidden rounded border bg-background px-1.5 py-0.5 font-mono text-[10px] font-medium sm:inline">{shortcut}</kbd>
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent showCloseButton={false} className="top-[12vh] translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-xl">
          <DialogTitle className="sr-only">{t('search.open')}</DialogTitle>
          <div className="flex items-center gap-2 border-b px-3">
            <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
            <input
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={onKeyDown}
              placeholder={t('search.placeholder')}
              className="h-12 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
              role="combobox"
              aria-expanded
              aria-controls="global-search-list"
              aria-activedescendant={results[active] ? `gs-${active}` : undefined}
              data-testid="global-search-input"
            />
            {loading && <Loader2 className="h-4 w-4 shrink-0 animate-spin text-muted-foreground" />}
          </div>

          <div ref={listRef} id="global-search-list" role="listbox" className="max-h-[60vh] overflow-y-auto p-2">
            {results.length === 0 && (
              <p className="px-3 py-8 text-center text-sm text-muted-foreground">
                {loading ? t('search.searching') : term.length < 2 ? t('search.typeMore') : t('search.empty', { term })}
              </p>
            )}
            {sections.map(({ title, kind }) => {
              const rows = results.map((r, i) => ({ r, i })).filter(({ r }) => r.kind === kind);
              if (!rows.length) return null;
              return (
                <div key={kind} className="mb-1">
                  <p className="px-2 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{title}</p>
                  {rows.map(({ r, i }) => (
                    <div
                      key={r.key}
                      id={`gs-${i}`}
                      data-index={i}
                      role="option"
                      aria-selected={i === active}
                      onMouseMove={() => setActive(i)}
                      onClick={() => go(r)}
                      className={cn('flex cursor-pointer items-center gap-3 rounded-md px-2 py-2 text-sm', i === active ? 'bg-muted' : '')}
                      data-testid={`global-search-${r.kind}`}
                    >
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-md border bg-background text-muted-foreground">
                        {r.kind === 'page' ? <r.icon className="h-4 w-4" />
                          : r.kind === 'entry' ? <FileText className="h-4 w-4" />
                          : r.thumb ? <img src={r.thumb} alt="" className="h-full w-full object-cover" loading="lazy" />
                          : <ImageIcon className="h-4 w-4" />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium text-foreground">{r.label}</span>
                        {r.kind !== 'page' && <span className="block truncate text-xs text-muted-foreground">{r.sub}</span>}
                      </span>
                      {r.kind === 'entry' && (
                        <span className="shrink-0 rounded-full border px-1.5 py-0.5 text-[10px] text-muted-foreground">{statusName(r.status)}</span>
                      )}
                      {i === active && <CornerDownLeft className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
                    </div>
                  ))}
                </div>
              );
            })}
          </div>

          <div className="flex items-center gap-3 border-t px-3 py-2 text-[11px] text-muted-foreground">
            <span><kbd className="font-mono">↑↓</kbd> {t('search.navigate')}</span>
            <span><kbd className="font-mono">↵</kbd> {t('search.select')}</span>
            <span><kbd className="font-mono">Esc</kbd> {t('search.close')}</span>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
