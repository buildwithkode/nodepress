'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useTranslations } from 'use-intl';
import { Loader2 } from 'lucide-react';
import api from '@/lib/axios';
import { useLocales } from '@/lib/locales';
import { SITE_LAYOUT_OPEN_KEY } from '@/components/SingleEntrySetting';

/**
 * Site layout → a single-entry type (Header, Footer): opens its one page in the editor, in the
 * default language when it has one; with no page yet, opens a new one.
 */
export default function SiteLayoutPage() {
  const { type } = useParams<{ type: string }>();
  const router = useRouter();
  const t = useTranslations('nav');
  const locales = useLocales();
  const defaultLocale = locales?.defaultLocale;
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!defaultLocale) return; // languages still loading
    let cancelled = false;
    (async () => {
      try {
        const types: Array<{ id: number; name: string }> = (await api.get('/content-types')).data ?? [];
        const ct = types.find((c) => c.name === type);
        if (!ct) throw new Error('not found');
        const res = await api.get('/entries', { params: { contentTypeId: ct.id, limit: 100 } });
        const entries: Array<{ id: number; locale?: string }> = res.data?.data ?? res.data ?? [];
        const entry = entries.find((e) => (e.locale ?? defaultLocale) === defaultLocale) ?? entries[0];
        if (cancelled) return;
        // The sidebar keeps this Site layout item lit while its page is open in the editor
        if (entry) {
          try { sessionStorage.setItem(SITE_LAYOUT_OPEN_KEY, JSON.stringify({ path: `/pages/${entry.id}/edit`, href: `/site-layout/${type}` })); } catch { /* storage blocked */ }
        }
        router.replace(entry ? `/pages/${entry.id}/edit` : `/pages/new?ct=${ct.id}`);
      } catch {
        if (!cancelled) setFailed(true);
      }
    })();
    return () => { cancelled = true; };
  }, [type, defaultLocale, router]);

  return (
    <div className="flex min-h-[40vh] items-center justify-center text-sm text-muted-foreground">
      {failed ? t('siteLayoutMissing') : <Loader2 className="h-5 w-5 animate-spin" />}
    </div>
  );
}
