'use client';

import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { useTranslations } from 'use-intl';
import { Loader2, SearchCheck } from 'lucide-react';
import AdminGuard from '@/components/AdminGuard';
import { ReadOnly } from '@/components/ReadOnly';
import { MediaPickerModal } from '@/components/MediaPickerModal';
import { forgetSiteAddress } from '@/lib/site-address';
import api from '@/lib/axios';
import { apiErrorMessage } from '@/lib/api-error';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { SeoAudit } from './SeoAudit';

interface SeoSettings {
  websiteUrl: string | null;
  defaultImage: string | null;
  titleTemplate: string | null;
  twitterSite: string | null;
  /** SITE_URL from the server's environment — used when websiteUrl is empty. */
  envWebsiteUrl?: string | null;
}

type Form = { websiteUrl: string; defaultImage: string; titleTemplate: string; twitterSite: string };
const toForm = (s: SeoSettings): Form => ({
  websiteUrl: s.websiteUrl ?? '',
  defaultImage: s.defaultImage ?? '',
  titleTemplate: s.titleTemplate ?? '',
  twitterSite: s.twitterSite ?? '',
});

/** SEO: the site audit and the site-wide search settings. */
export default function SeoPage() {
  const t = useTranslations('seo');
  const tc = useTranslations('common');
  const [saved, setSaved] = useState<SeoSettings | null>(null);
  const [form, setForm] = useState<Form>({ websiteUrl: '', defaultImage: '', titleTemplate: '', twitterSite: '' });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.get<SeoSettings>('/seo/settings')
      .then((r) => { setSaved(r.data); setForm(toForm(r.data)); })
      .catch((err) => toast.error(apiErrorMessage(err, t('toasts.loadFailed'))));
  }, [t]);

  const dirty = useMemo(() => !!saved && JSON.stringify(toForm(saved)) !== JSON.stringify(form), [saved, form]);
  const set = (k: keyof Form) => (v: string) => setForm((f) => ({ ...f, [k]: v }));
  const urlInvalid = !!form.websiteUrl.trim() && !/^https?:\/\/[^\s/]+/i.test(form.websiteUrl.trim());
  const templateInvalid = !!form.titleTemplate.trim() && !form.titleTemplate.includes('{title}');

  const save = async () => {
    setSaving(true);
    try {
      const res = await api.put<SeoSettings>('/seo/settings', form);
      forgetSiteAddress(); // page editors build addresses and Live Preview on it
      const next = { ...res.data, envWebsiteUrl: saved?.envWebsiteUrl };
      setSaved(next);
      setForm(toForm(next));
      toast.success(t('toasts.saved'));
    } catch (err) {
      toast.error(apiErrorMessage(err, t('toasts.saveFailed')));
    } finally {
      setSaving(false);
    }
  };

  const example = (form.titleTemplate.trim() || '{title}').replace('{title}', t('settings.exampleTitle'));

  return (
    <AdminGuard module="seo">
      <div className="w-full space-y-6">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <SearchCheck className="h-5 w-5" /> {t('title')}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">{t('subtitle')}</p>
        </div>

        <SeoAudit />

        <ReadOnly module="seo">
          <Card>
            <CardHeader>
              <CardTitle>{t('settings.title')}</CardTitle>
              <CardDescription>{t('settings.description')}</CardDescription>
            </CardHeader>
            <CardContent>
              {!saved ? (
                <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> {tc('loading')}</div>
              ) : (
                <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="seo-website">{t('settings.websiteUrl')}</Label>
                    <Input
                      id="seo-website"
                      type="url"
                      inputMode="url"
                      placeholder={saved.envWebsiteUrl || 'https://example.com'}
                      value={form.websiteUrl}
                      onChange={(e) => set('websiteUrl')(e.target.value)}
                      aria-invalid={urlInvalid}
                      className="font-mono text-xs"
                    />
                    <p className={urlInvalid ? 'text-xs text-destructive' : 'text-xs text-muted-foreground'}>
                      {urlInvalid
                        ? t('settings.websiteUrlInvalid')
                        : saved.envWebsiteUrl && !form.websiteUrl.trim()
                          ? t('settings.websiteUrlEnv', { url: saved.envWebsiteUrl })
                          : t('settings.websiteUrlHint')}
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="seo-title-template">{t('settings.titleTemplate')}</Label>
                    <Input
                      id="seo-title-template"
                      placeholder="{title} | Brand"
                      value={form.titleTemplate}
                      onChange={(e) => set('titleTemplate')(e.target.value)}
                      aria-invalid={templateInvalid}
                      className="font-mono text-xs"
                    />
                    <p className={templateInvalid ? 'text-xs text-destructive' : 'text-xs text-muted-foreground'}>
                      {templateInvalid ? t('settings.titleTemplateInvalid') : t('settings.titleTemplateHint', { example })}
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <Label>{t('settings.defaultImage')}</Label>
                    <MediaPickerModal
                      value={form.defaultImage ? { url: form.defaultImage, alt: '' } : null}
                      onChange={(v) => set('defaultImage')(v?.url ?? '')}
                    />
                    <p className="text-xs text-muted-foreground">{t('settings.defaultImageHint')}</p>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="seo-twitter">{t('settings.twitterSite')}</Label>
                    <Input
                      id="seo-twitter"
                      placeholder="@brand"
                      value={form.twitterSite}
                      onChange={(e) => set('twitterSite')(e.target.value)}
                      className="font-mono text-xs"
                    />
                    <p className="text-xs text-muted-foreground">{t('settings.twitterSiteHint')}</p>
                  </div>

                  <div className="flex justify-end lg:col-span-2">
                    <Button data-save-shortcut type="button" onClick={save} disabled={!dirty || saving || urlInvalid || templateInvalid}>
                      {saving && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
                      {tc('save')}
                    </Button>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </ReadOnly>
      </div>
    </AdminGuard>
  );
}
