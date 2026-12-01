'use client';

import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { useTranslations } from 'use-intl';
import { Check, Cookie, Copy, ExternalLink, Loader2, Plus, RotateCcw, Trash2 } from 'lucide-react';
import AdminGuard from '@/components/AdminGuard';
import { ReadOnly } from '@/components/ReadOnly';
import api from '@/lib/axios';
import { apiErrorMessage } from '@/lib/api-error';
import { localeLabel, useLocales } from '@/lib/locales';
import { useAccess } from '@/lib/use-access';
import { cn } from '@/lib/utils';
import { Button, buttonVariants } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from '@/components/ui/alert-dialog';

// Mirrors backend/src/consent/consent-settings.ts.
const CATEGORIES = ['analytics', 'marketing', 'preferences'] as const;
type Category = (typeof CATEGORIES)[number];
const POSITIONS = ['bottom', 'bottom-left', 'center'] as const;
const TEXT_KEYS = [
  'title', 'message', 'acceptAll', 'rejectAll', 'customize', 'save', 'policyLink',
  'necessaryLabel', 'necessaryDescription', 'analyticsLabel', 'analyticsDescription',
  'marketingLabel', 'marketingDescription', 'preferencesLabel', 'preferencesDescription',
] as const;
type TextKey = (typeof TEXT_KEYS)[number];
/** The banner's built-in wording (used where a language has none of its own). */
const DEFAULT_TEXTS: Record<TextKey, string> = {
  title: 'We value your privacy',
  message: 'We use cookies to make this site work, to understand how it is used and to improve it. Choose which ones you allow.',
  acceptAll: 'Accept all',
  rejectAll: 'Reject all',
  customize: 'Customize',
  save: 'Save choices',
  policyLink: 'Cookie policy',
  necessaryLabel: 'Necessary',
  necessaryDescription: 'Needed for the site to work, such as remembering this choice. Always on.',
  analyticsLabel: 'Analytics',
  analyticsDescription: 'Help us understand how the site is used, such as which pages people visit.',
  marketingLabel: 'Marketing',
  marketingDescription: 'Used to show relevant ads and to measure campaigns.',
  preferencesLabel: 'Preferences',
  preferencesDescription: 'Remember your settings, such as language or region.',
};
const GA_ID = /^G-[A-Z0-9]{4,20}$/i;
const GTM_ID = /^GTM-[A-Z0-9]{4,12}$/i;

interface Script { name: string; src: string; category: Category }
interface Settings {
  enabled: boolean;
  version: number;
  position: (typeof POSITIONS)[number];
  policyUrl: string | null;
  categories: Category[];
  googleAnalyticsId: string | null;
  googleTagManagerId: string | null;
  googleConsentMode: boolean;
  scripts: Script[];
  texts: Record<string, Partial<Record<TextKey, string>>>;
  scriptUrl?: string;
}
type Form = Omit<Settings, 'version' | 'scriptUrl' | 'policyUrl' | 'googleAnalyticsId' | 'googleTagManagerId'> & {
  policyUrl: string; googleAnalyticsId: string; googleTagManagerId: string;
};
const toForm = (s: Settings): Form => ({
  enabled: s.enabled,
  position: s.position,
  policyUrl: s.policyUrl ?? '',
  categories: s.categories,
  googleAnalyticsId: s.googleAnalyticsId ?? '',
  googleTagManagerId: s.googleTagManagerId ?? '',
  googleConsentMode: s.googleConsentMode,
  scripts: s.scripts,
  texts: s.texts,
});

const code = 'rounded bg-muted px-1 py-0.5 font-mono text-[11px]';
const textareaCls = 'flex w-full rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring';

function Snippet({ value, testId }: { value: string; testId: string }) {
  const tc = useTranslations('common');
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-start gap-2 rounded-md border bg-muted/40 p-2">
      <pre className="min-w-0 flex-1 overflow-x-auto whitespace-pre-wrap break-all font-mono text-xs" data-testid={testId}>{value}</pre>
      <Button type="button" variant="ghost" size="sm" className="h-7 shrink-0 px-2" aria-label={tc('copy')}
        onClick={() => navigator.clipboard.writeText(value).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); })}>
        {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
      </Button>
    </div>
  );
}

/** Cookie consent: the banner on the website and what it lets load (Google Analytics, Tag Manager, scripts). */
export default function ConsentPage() {
  const t = useTranslations('consent');
  const tc = useTranslations('common');
  const locales = useLocales();
  const { canEdit } = useAccess();
  const [saved, setSaved] = useState<Settings | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [saving, setSaving] = useState(false);
  const [renewing, setRenewing] = useState(false);
  const [lang, setLang] = useState<string | null>(null);

  useEffect(() => {
    api.get<Settings>('/consent/settings')
      .then((r) => { setSaved(r.data); setForm(toForm(r.data)); })
      .catch((err) => toast.error(apiErrorMessage(err, t('toasts.loadFailed'))));
  }, [t]);

  const defaultLocale = locales?.defaultLocale ?? 'en';
  const languages = useMemo(() => {
    const set = new Set([defaultLocale, ...(locales?.locales ?? []), ...Object.keys(form?.texts ?? {})]);
    return [...set];
  }, [defaultLocale, locales, form?.texts]);
  const activeLang = lang && languages.includes(lang) ? lang : defaultLocale;

  const dirty = !!saved && !!form && JSON.stringify(toForm(saved)) !== JSON.stringify(form);
  const update = (patch: Partial<Form>) => setForm((f) => (f ? { ...f, ...patch } : f));

  if (!form || !saved) {
    return (
      <AdminGuard module="consent">
        <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> {tc('loading')}</div>
      </AdminGuard>
    );
  }

  const gaInvalid = !!form.googleAnalyticsId.trim() && !GA_ID.test(form.googleAnalyticsId.trim());
  const gtmInvalid = !!form.googleTagManagerId.trim() && !GTM_ID.test(form.googleTagManagerId.trim());
  const policyInvalid = !!form.policyUrl.trim() && !/^(https?:\/\/\S+|\/(?!\/)\S*)$/i.test(form.policyUrl.trim());
  const badScript = form.scripts.findIndex((s) => !s.name.trim() || !/^https:\/\/\S+$/i.test(s.src.trim()));
  const invalid = gaInvalid || gtmInvalid || policyInvalid || badScript >= 0;

  const save = async () => {
    setSaving(true);
    try {
      const res = await api.put<Settings>('/consent/settings', {
        ...form,
        policyUrl: form.policyUrl.trim() || null,
        googleAnalyticsId: form.googleAnalyticsId.trim() || null,
        googleTagManagerId: form.googleTagManagerId.trim() || null,
        scripts: form.scripts.map((s) => ({ ...s, name: s.name.trim(), src: s.src.trim() })),
      });
      const next = { ...res.data, scriptUrl: saved.scriptUrl };
      setSaved(next);
      setForm(toForm(next));
      toast.success(t('toasts.saved'));
    } catch (err) {
      toast.error(apiErrorMessage(err, t('toasts.saveFailed')));
    } finally {
      setSaving(false);
    }
  };

  const renew = async () => {
    setRenewing(true);
    try {
      const res = await api.post<Settings>('/consent/renew');
      setSaved((s) => (s ? { ...s, version: res.data.version } : s));
      toast.success(t('toasts.renewed'));
    } catch (err) {
      toast.error(apiErrorMessage(err, t('toasts.renewFailed')));
    } finally {
      setRenewing(false);
    }
  };

  const scriptUrl = saved.scriptUrl || '/api/consent/script.js';
  const tag = `<script src="${scriptUrl}" defer></script>`;
  const texts = form.texts[activeLang] ?? {};
  // What shows when a box is empty: the default language's wording, then the built-in English.
  const fallback = (k: TextKey) => (activeLang !== defaultLocale && form.texts[defaultLocale]?.[k]) || DEFAULT_TEXTS[k];
  const setText = (k: TextKey, v: string) => {
    const nextLang = { ...texts, [k]: v };
    if (!v) delete nextLang[k];
    update({ texts: { ...form.texts, [activeLang]: nextLang } });
  };
  const setScript = (i: number, patch: Partial<Script>) => update({ scripts: form.scripts.map((s, j) => (j === i ? { ...s, ...patch } : s)) });
  const noGoogle = !form.googleAnalyticsId.trim() && !form.googleTagManagerId.trim();

  return (
    <AdminGuard module="consent">
      <div className="w-full space-y-6 pb-16">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <Cookie className="h-5 w-5" /> {t('title')}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">{t('subtitle')}</p>
        </div>

        <ReadOnly module="consent">
          {/* On your website */}
          <Card>
            <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0">
              <div>
                <CardTitle>{t('site.title')}</CardTitle>
                <CardDescription>{t('site.description')}</CardDescription>
              </div>
              <div className="flex items-center gap-2.5">
                <Label htmlFor="consent-enabled" className="text-sm">{form.enabled ? t('site.on') : t('site.off')}</Label>
                <Switch id="consent-enabled" checked={form.enabled} onCheckedChange={(v) => update({ enabled: v })} />
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-1.5">
                <Label>{t('site.tag')}</Label>
                <Snippet value={tag} testId="consent-tag" />
                <p className="text-xs text-muted-foreground">{t('site.tagHint')}</p>
              </div>
              <div className="space-y-1.5">
                <Label>{t('site.link')}</Label>
                <Snippet value={`<a href="#" data-np-consent-open>${t('site.linkText')}</a>`} testId="consent-link" />
                <p className="text-xs text-muted-foreground">{t('site.linkHint')}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2 border-t pt-4">
                <a href={`/api/consent/preview?locale=${encodeURIComponent(activeLang)}`} target="_blank" rel="noopener noreferrer"
                  className={buttonVariants({ variant: 'outline', size: 'sm' })} data-testid="consent-preview">
                  <ExternalLink className="mr-1.5 h-3.5 w-3.5" /> {t('site.preview')}
                </a>
                {dirty && <span className="text-xs text-muted-foreground">{t('site.previewSaved')}</span>}
                <div className="ml-auto flex items-center gap-2">
                  <span className="text-xs text-muted-foreground">{t('site.version', { version: saved.version })}</span>
                  {canEdit('consent') && (
                    <AlertDialog>
                      <AlertDialogTrigger render={<Button type="button" variant="outline" size="sm" disabled={renewing} data-testid="consent-renew" />}>
                        {renewing ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="mr-1.5 h-3.5 w-3.5" />}
                        {t('site.renew')}
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>{t('site.renewTitle')}</AlertDialogTitle>
                          <AlertDialogDescription>{t('site.renewDescription')}</AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>{tc('cancel')}</AlertDialogCancel>
                          <AlertDialogAction onClick={renew}>{t('site.renewConfirm')}</AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  )}
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Google */}
          <Card className="mt-6">
            <CardHeader>
              <CardTitle>{t('google.title')}</CardTitle>
              <CardDescription>{t('google.description')}</CardDescription>
            </CardHeader>
            <CardContent className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="consent-ga">{t('google.ga')}</Label>
                <Input id="consent-ga" placeholder="G-XXXXXXXXXX" value={form.googleAnalyticsId} onChange={(e) => update({ googleAnalyticsId: e.target.value })}
                  aria-invalid={gaInvalid} className={cn('font-mono text-xs', gaInvalid && 'border-destructive')} />
                <p className={gaInvalid ? 'text-xs text-destructive' : 'text-xs text-muted-foreground'}>{gaInvalid ? t('google.gaInvalid') : t('google.gaHint')}</p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="consent-gtm">{t('google.gtm')}</Label>
                <Input id="consent-gtm" placeholder="GTM-XXXXXXX" value={form.googleTagManagerId} onChange={(e) => update({ googleTagManagerId: e.target.value })}
                  aria-invalid={gtmInvalid} className={cn('font-mono text-xs', gtmInvalid && 'border-destructive')} />
                <p className={gtmInvalid ? 'text-xs text-destructive' : 'text-xs text-muted-foreground'}>{gtmInvalid ? t('google.gtmInvalid') : t('google.gtmHint')}</p>
              </div>
              <div className="flex items-start gap-3 lg:col-span-2">
                <Switch id="consent-mode" checked={form.googleConsentMode} onCheckedChange={(v) => update({ googleConsentMode: v })} />
                <div>
                  <Label htmlFor="consent-mode">{t('google.consentMode')}</Label>
                  <p className="text-xs text-muted-foreground">{t('google.consentModeHint')}</p>
                </div>
              </div>
              {noGoogle && <p className="text-xs text-muted-foreground lg:col-span-2">{t('google.none')}</p>}
            </CardContent>
          </Card>

          {/* Categories */}
          <Card className="mt-6">
            <CardHeader>
              <CardTitle>{t('categories.title')}</CardTitle>
              <CardDescription>{t('categories.description')}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex items-start gap-3 opacity-70">
                <Switch id="cat-necessary" checked onCheckedChange={() => {}} disabled />
                <div>
                  <Label htmlFor="cat-necessary">{t('categories.necessary')}</Label>
                  <p className="text-xs text-muted-foreground">{t('categories.necessaryHint')}</p>
                </div>
              </div>
              {CATEGORIES.map((c) => (
                <div key={c} className="flex items-start gap-3">
                  <Switch id={`cat-${c}`} checked={form.categories.includes(c)}
                    onCheckedChange={(on) => update({ categories: CATEGORIES.filter((x) => (x === c ? on : form.categories.includes(x))) })} />
                  <div>
                    <Label htmlFor={`cat-${c}`}>{t(`categories.${c}`)}</Label>
                    <p className="text-xs text-muted-foreground">{t(`categories.${c}Hint`)}</p>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>

          {/* Banner */}
          <Card className="mt-6">
            <CardHeader>
              <CardTitle>{t('banner.title')}</CardTitle>
              <CardDescription>{t('banner.description')}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="consent-position">{t('banner.position')}</Label>
                  <select id="consent-position" value={form.position} onChange={(e) => update({ position: e.target.value as Form['position'] })}
                    className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm">
                    {POSITIONS.map((p) => <option key={p} value={p}>{t(`banner.positions.${p}`)}</option>)}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="consent-policy">{t('banner.policyUrl')}</Label>
                  <Input id="consent-policy" placeholder="/privacy" value={form.policyUrl} onChange={(e) => update({ policyUrl: e.target.value })}
                    aria-invalid={policyInvalid} className={cn('font-mono text-xs', policyInvalid && 'border-destructive')} />
                  <p className={policyInvalid ? 'text-xs text-destructive' : 'text-xs text-muted-foreground'}>{policyInvalid ? t('banner.policyUrlInvalid') : t('banner.policyUrlHint')}</p>
                </div>
              </div>

              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-1" role="tablist" aria-label={t('banner.wording')}>
                  <span className="mr-2 text-sm font-medium">{t('banner.wording')}</span>
                  {languages.map((l) => (
                    <button key={l} type="button" role="tab" aria-selected={l === activeLang} onClick={() => setLang(l)}
                      className={cn('rounded-md border px-2.5 py-1 text-xs', l === activeLang ? 'border-primary bg-primary/10 font-medium' : 'text-muted-foreground hover:bg-muted/40')}>
                      {localeLabel(l)} <span className="font-mono text-[10px] uppercase opacity-70">{l}</span>
                      {form.texts[l] && Object.keys(form.texts[l]).length > 0 && <span className="ml-1 text-primary">•</span>}
                    </button>
                  ))}
                </div>
                <p className="text-xs text-muted-foreground">{t('banner.wordingHint')}</p>
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2" data-testid="consent-texts">
                  {TEXT_KEYS.map((k) => (
                    <div key={`${activeLang}-${k}`} className={cn('space-y-1.5', (k === 'message' || k.endsWith('Description')) && 'lg:col-span-2')}>
                      <Label htmlFor={`text-${k}`} className="text-xs">{t(`texts.${k}`)}</Label>
                      {k === 'message' || k.endsWith('Description') ? (
                        <textarea id={`text-${k}`} rows={k === 'message' ? 3 : 2} className={textareaCls} placeholder={fallback(k)}
                          value={texts[k] ?? ''} onChange={(e) => setText(k, e.target.value)} maxLength={k === 'message' ? 1000 : 300} />
                      ) : (
                        <Input id={`text-${k}`} placeholder={fallback(k)} value={texts[k] ?? ''} onChange={(e) => setText(k, e.target.value)} maxLength={300} />
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Other scripts */}
          <Card className="mt-6">
            <CardHeader>
              <CardTitle>{t('scripts.title')}</CardTitle>
              <CardDescription>
                {t.rich('scripts.description', { code: (chunks) => <code className={code}>{chunks}</code> })}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {form.scripts.length === 0 && <p className="text-sm text-muted-foreground">{t('scripts.empty')}</p>}
              {form.scripts.map((s, i) => {
                const bad = i === badScript;
                return (
                  <div key={i} className="grid grid-cols-1 gap-2 rounded-md border p-3 md:grid-cols-[1fr_2fr_10rem_auto]" data-testid="consent-script">
                    <Input aria-label={t('scripts.name')} placeholder={t('scripts.name')} value={s.name} onChange={(e) => setScript(i, { name: e.target.value })} maxLength={100} />
                    <Input aria-label={t('scripts.src')} placeholder="https://…/script.js" value={s.src} onChange={(e) => setScript(i, { src: e.target.value })}
                      className={cn('font-mono text-xs', bad && !/^https:\/\/\S+$/i.test(s.src.trim()) && 'border-destructive')} />
                    <select aria-label={t('scripts.category')} value={s.category} onChange={(e) => setScript(i, { category: e.target.value as Category })}
                      className="h-9 rounded-md border border-input bg-background px-2 text-sm">
                      {CATEGORIES.map((c) => <option key={c} value={c}>{t(`categories.${c}`)}</option>)}
                    </select>
                    <Button type="button" variant="ghost" size="sm" className="h-9 text-destructive hover:text-destructive" aria-label={tc('delete')}
                      onClick={() => update({ scripts: form.scripts.filter((_, j) => j !== i) })}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                    {bad && <p className="text-xs text-destructive md:col-span-4">{t('scripts.invalid')}</p>}
                  </div>
                );
              })}
              <Button type="button" variant="outline" size="sm" disabled={form.scripts.length >= 20}
                onClick={() => update({ scripts: [...form.scripts, { name: '', src: '', category: 'analytics' }] })}>
                <Plus className="mr-1.5 h-3.5 w-3.5" /> {t('scripts.add')}
              </Button>
            </CardContent>
          </Card>

          <div className="sticky bottom-0 z-10 mt-6 flex items-center justify-end gap-3 border-t bg-background/90 py-3 backdrop-blur">
            {dirty && <span className="text-xs text-muted-foreground">{t('unsaved')}</span>}
            <Button data-save-shortcut type="button" onClick={save} disabled={!dirty || saving || invalid} data-testid="consent-save">
              {saving && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
              {tc('save')}
            </Button>
          </div>
        </ReadOnly>
      </div>
    </AdminGuard>
  );
}
