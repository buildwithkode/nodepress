'use client';

import { useTranslations } from 'use-intl';

/** Content type editor: whether the type holds one page only (a Header, a Footer), listed under Site layout. */
export function SingleEntrySetting({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  const t = useTranslations('contentTypes');
  return (
    <label className="flex cursor-pointer select-none items-start gap-2.5 rounded-lg border px-4 py-3" data-testid="single-entry-setting">
      <input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 h-4 w-4 rounded border border-input" />
      <span>
        <span className="block text-sm font-medium">{t('singleEntry')}</span>
        <span className="block text-xs text-muted-foreground">{t('singleEntryHint')}</span>
      </span>
    </label>
  );
}

/** Tells the sidebar to read the content types again, so Site layout shows a change at once. */
export const announceContentTypesChanged = () => window.dispatchEvent(new Event('np:content-types-changed'));

/** sessionStorage: the editor page a Site layout item opened, so the sidebar keeps that item lit. */
export const SITE_LAYOUT_OPEN_KEY = 'np_site_layout_open';
