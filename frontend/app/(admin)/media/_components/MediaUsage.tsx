'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, Loader2 } from 'lucide-react';
import { useTranslations } from 'use-intl';
import api from '@/lib/axios';

interface UsageEntry {
  id: number;
  slug: string;
  locale: string;
  status: string;
  trashed: boolean;
  contentType: { id: number; name: string; displayName: string | null };
}

export interface MediaUsageResult {
  entries: UsageEntry[];
  /** Every matching entry, including ones the viewer can't read. */
  total: number;
  /** Matching entries of types the viewer can't read (counted, not listed). */
  hidden: number;
  brandLogo: boolean;
}

/** Loads GET /media/:filename/usage once per filename. */
function useMediaUsage(filename: string) {
  const [usage, setUsage] = useState<MediaUsageResult | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    setUsage(null);
    setFailed(false);
    api.get(`/media/${encodeURIComponent(filename)}/usage`)
      .then((res) => { if (live) setUsage(res.data); })
      .catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [filename]);
  return { usage, failed };
}

/** Full list for the "Where used" dialog. */
export function MediaUsageList({ filename }: { filename: string }) {
  const t = useTranslations('media');
  const tc = useTranslations('common');
  const { usage, failed } = useMediaUsage(filename);

  if (failed) return <p className="text-sm text-destructive">{t('usage.failed')}</p>;
  if (!usage) {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> {t('usage.loading')}
      </p>
    );
  }
  if (usage.total === 0 && !usage.brandLogo) {
    return <p className="text-sm text-muted-foreground" data-testid="media-usage-none">{t('usage.none')}</p>;
  }

  return (
    <div className="space-y-2" data-testid="media-usage-list">
      {usage.brandLogo && (
        <p className="rounded-md border px-3 py-2 text-sm">
          <Link href="/brand" className="font-medium hover:underline">{t('usage.brandLogo')}</Link>
        </p>
      )}
      {usage.entries.length > 0 && (
        <ul className="max-h-80 divide-y overflow-y-auto rounded-md border">
          {usage.entries.map((e) => (
            <li key={e.id} className="flex items-center gap-2 px-3 py-2 text-sm">
              <span className="shrink-0 rounded bg-secondary px-1.5 py-0.5 text-[10px] text-muted-foreground">
                {e.contentType.displayName || e.contentType.name}
              </span>
              {e.trashed
                ? <span className="min-w-0 truncate font-mono text-xs text-muted-foreground">{e.slug}</span>
                : <Link href={`/pages/${e.id}/edit`} className="min-w-0 truncate font-mono text-xs hover:underline">{e.slug}</Link>}
              <span className="ml-auto flex shrink-0 items-center gap-1.5 text-[10px] text-muted-foreground">
                <span className="uppercase">{e.locale}</span>
                <span>·</span>
                <span>{e.trashed ? t('usage.trashed') : tc(`statuses.${e.status}` as any)}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      {usage.total - usage.hidden > usage.entries.length && (
        <p className="text-xs text-muted-foreground">{t('usage.more', { shown: usage.entries.length, total: usage.total - usage.hidden })}</p>
      )}
      {usage.hidden > 0 && (
        <p className="text-xs text-muted-foreground">{t('usage.hidden', { count: usage.hidden })}</p>
      )}
    </div>
  );
}

/** One-line warning inside the delete confirmation. */
export function MediaUsageWarning({ filename }: { filename: string }) {
  const t = useTranslations('media');
  const { usage, failed } = useMediaUsage(filename);

  if (failed) return null;
  if (!usage) {
    return (
      <span className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
        <Loader2 className="h-3 w-3 animate-spin" /> {t('usage.loading')}
      </span>
    );
  }
  const live = usage.entries.filter((e) => !e.trashed).length + usage.hidden;
  if (live === 0 && !usage.brandLogo) {
    return <span className="mt-2 block text-xs text-muted-foreground">{t('usage.none')}</span>;
  }
  return (
    <span className="mt-2 flex items-start gap-1.5 rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-2 text-xs text-amber-700 dark:text-amber-300" data-testid="media-usage-warning">
      <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" />
      <span>
        {live > 0 && t('usage.warn', { count: live })}
        {usage.brandLogo && <>{live > 0 && ' '}{t('usage.warnLogo')}</>}
      </span>
    </span>
  );
}
