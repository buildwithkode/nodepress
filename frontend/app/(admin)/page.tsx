'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Layers, FileText, Image, Key, ArrowRight, LayoutGrid, Plus,
  Clock, Globe, Copy, Check, ClipboardList, Inbox, ToggleRight, ToggleLeft,
} from 'lucide-react';
import { useLocale, useTranslations } from 'use-intl';
import { useFetch } from '../../lib/useFetch';
import { copyText } from '@/lib/copy-text';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { TwoFactorReminder } from '@/components/TwoFactorReminder';

interface ContentType { id: number; name: string; schema: any[]; allowedMethods: string[] | null }
interface Entry       { id: number; slug: string; status?: string; contentTypeId: number; createdAt: string }
interface MediaFile   { id: number; filename: string; url: string; mimetype: string; createdAt: string }
interface FormRow     { id: number; name: string; slug: string; isActive: boolean; fields: any[]; _count: { submissions: number } }
interface RecentSub   { id: number; createdAt: string; data: Record<string, unknown>; form: { id: number; name: string; slug: string } }

function StatCard({ label, sub, value, icon: Icon, loading, href }: {
  label: string; sub: string; value: number; icon: React.ElementType; loading: boolean; href: string;
}) {
  const router = useRouter();
  return (
    <Card className="cursor-pointer bg-sidebar hover:border-primary/50 transition-colors" onClick={() => router.push(href)}>
      <CardContent className="flex flex-col gap-3">
        <div className="flex items-start justify-between">
          <p className="text-sm text-muted-foreground font-medium">{label}</p>
          <div className="size-9 rounded-md bg-secondary flex items-center justify-center shrink-0">
            <Icon className="h-4 w-4 text-muted-foreground" />
          </div>
        </div>
        {loading
          ? <Skeleton className="h-8 w-16" />
          : <p className="text-3xl font-bold text-foreground leading-none">{value}</p>}
        <p className="text-xs text-muted-foreground">{sub}</p>
      </CardContent>
    </Card>
  );
}

export default function DashboardPage() {
  const router = useRouter();
  const t = useTranslations('dashboard');
  const tc = useTranslations('common');
  const locale = useLocale();
  const [selectedCT,  setSelectedCT]   = useState<ContentType | null>(null);
  const [copiedUrl,   setCopiedUrl]    = useState<string | null>(null);

  // Stale-while-revalidate: cached data renders instantly on revisit,
  // background revalidation happens when data is older than 30 s.
  const { data: contentTypes = [], loading: loadingCT }     = useFetch<ContentType[]>('/content-types');
  const { data: entriesResp,       loading: loadingEnt }    = useFetch<{ data: Entry[]; meta?: { total: number } }>('/entries');
  const { data: countsResp }                                = useFetch<{ totals: Record<number, number>; pending: Record<number, number> }>('/entries/counts');
  const { data: mediaResp,         loading: loadingMed }    = useFetch<{ data: MediaFile[]; meta?: { total: number } }>('/media');
  const { data: apiKeys = [],      loading: loadingKeys }   = useFetch<any[]>('/api-keys');
  const { data: formsResp,         loading: loadingForms }  = useFetch<{ data: FormRow[] }>('/forms?limit=100');
  const { data: recentSubs = [],   loading: loadingSubs }   = useFetch<RecentSub[]>('/forms/submissions/recent');
  const { data: pendingResp }   = useFetch<{ meta: { total: number } }>('/entries?status=pending_review&limit=1');

  const entries    = entriesResp?.data ?? [];
  const media      = mediaResp?.data   ?? [];
  const forms      = formsResp?.data   ?? [];
  const apiKeyCount = Array.isArray(apiKeys) ? apiKeys.length : 0;

  const loading = loadingCT || loadingEnt || loadingMed || loadingKeys || loadingForms || loadingSubs;

  if (contentTypes.length > 0 && !selectedCT) {
    setSelectedCT(contentTypes[0]);
  }

  const ctEntryCounts: Record<number, number> = countsResp?.totals
    ? { ...countsResp.totals }
    : {};
  const ctPendingCounts: Record<number, number> = countsResp?.pending
    ? { ...countsResp.pending }
    : {};

  if (!countsResp?.totals) {
    entries.forEach((e) => {
      ctEntryCounts[e.contentTypeId] = (ctEntryCounts[e.contentTypeId] ?? 0) + 1;
      if (e.status === 'pending_review') {
        ctPendingCounts[e.contentTypeId] = (ctPendingCounts[e.contentTypeId] ?? 0) + 1;
      }
    });
  }

  const totalEntriesCount = countsResp?.totals
    ? Object.values(countsResp.totals).reduce((sum, n) => sum + n, 0)
    : (entriesResp?.meta?.total ?? entries.length);

  const recentMedia = [...media]
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, 6);

  const totalSubmissions    = forms.reduce((sum, f) => sum + f._count.submissions, 0);
  const activeForms         = forms.filter((f) => f.isActive).length;
  const pendingReviewCount  = pendingResp?.meta?.total ?? 0;

  const copyUrl = async (url: string) => {
    if (!(await copyText(url))) return;
    setCopiedUrl(url);
    setTimeout(() => setCopiedUrl(null), 2000);
  };

  const origin = typeof window !== 'undefined' ? window.location.origin : '';

  const subPreview = (data: Record<string, unknown>) => {
    const first = Object.values(data)[0];
    if (first === null || first === undefined) return '—';
    const str = String(first);
    return str.length > 40 ? str.slice(0, 40) + '…' : str;
  };

  return (
    <div className="space-y-8">

      {/* ── Header ── */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{t('title')}</h1>
          <p className="text-sm text-muted-foreground">
            {t('subtitle')}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" onClick={() => router.push('/pages/new')}>
            <Plus className="h-4 w-4 mr-1.5" /> {t('newEntry')}
          </Button>
        </div>
      </div>

      <TwoFactorReminder />

      {/* ── Stat cards (6) ── */}
      <div>
        <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground mb-4">{t('overview')}</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
          <StatCard label={t('stats.contentTypes')} sub={t('stats.contentTypesSub')}      value={contentTypes.length} icon={Layers}        loading={loading} href="/content-types" />
          <StatCard label={t('stats.totalEntries')} sub={t('stats.totalEntriesSub')}   value={totalEntriesCount}   icon={FileText}      loading={loading} href="/pages" />
          <StatCard label={t('stats.mediaFiles')} sub={t('stats.mediaFilesSub')}     value={mediaResp?.meta?.total ?? media.length}        icon={Image}         loading={loading} href="/media" />
          <StatCard label={t('stats.apiKeys')} sub={t('stats.apiKeysSub')}        value={apiKeyCount}         icon={Key}           loading={loading} href="/api-keys" />
          <StatCard label={t('stats.forms')} sub={t('stats.formsSub')}       value={activeForms}         icon={ClipboardList} loading={loading} href="/forms" />
          <StatCard label={t('stats.submissions')} sub={t('stats.submissionsSub')}    value={totalSubmissions}    icon={Inbox}         loading={loading} href="/forms" />
        </div>
      </div>

      {/* ── Pending review alert ── */}
      {pendingReviewCount > 0 && (
        <div
          className="flex items-center justify-between gap-4 rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 cursor-pointer hover:bg-amber-500/15 transition-colors dark:border-amber-500/40 dark:bg-amber-500/10 dark:hover:bg-amber-500/20"
          onClick={() => router.push('/pages?status=pending_review')}
        >
          <div className="flex items-center gap-2.5">
            <span className="relative flex h-2.5 w-2.5">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-amber-500"></span>
            </span>
            <p className="text-sm font-medium text-amber-800 dark:text-amber-300">
              {t.rich('pendingReview.message', {
                count: pendingReviewCount,
                b: (chunks) => <span className="font-bold">{chunks}</span>,
              })}
            </p>
          </div>
          <span className="text-xs font-semibold text-amber-700 dark:text-amber-400 underline underline-offset-2 shrink-0">{t('pendingReview.action')}</span>
        </div>
      )}

      {/* ── Content Types + Recent Entries ── */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">

        <Card className="bg-sidebar">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-semibold flex items-center gap-2">
              <LayoutGrid className="h-4 w-4 text-muted-foreground" /> {t('contentTypes.title')}
            </CardTitle>
            <Button variant="ghost" size="sm" className="gap-1 text-xs" onClick={() => router.push('/content-types')}>
              {t('viewAll')} <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </CardHeader>
          <CardContent>
            {loading ? (
              <div className="space-y-2">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-10 w-full" />)}</div>
            ) : contentTypes.length === 0 ? (
              <div className="py-8 text-center text-sm text-muted-foreground">
                {t('contentTypes.empty')}{' '}
                <button className="text-primary underline underline-offset-2" onClick={() => router.push('/content-types/new')}>{t('createOne')}</button>
              </div>
            ) : (
              <div className="space-y-1">
                {contentTypes.map((ct) => (
                  <div
                    key={ct.id}
                    className="flex items-center justify-between px-3 py-2.5 rounded-md hover:bg-muted/50 cursor-pointer transition-colors"
                    onClick={() => router.push(`/pages?ct=${ct.name}`)}
                  >
                    <div className="flex items-center gap-2.5">
                      <div className="size-2 rounded-full bg-primary/60" />
                      <span className="text-sm font-medium">{ct.name.replace(/_/g, ' ')}</span>
                      {ctPendingCounts[ct.id] > 0 && (
                        <span className="relative flex h-2 w-2" title={t('contentTypes.pendingReview', { count: ctPendingCounts[ct.id] })}>
                          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75"></span>
                          <span className="relative inline-flex rounded-full h-2 w-2 bg-amber-500"></span>
                        </span>
                      )}
                      <span className="text-xs text-muted-foreground">{t('fieldCount', { count: ct.schema.length })}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      {ctPendingCounts[ct.id] > 0 && (
                        <Badge variant="outline" className="bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/40 gap-1 text-[10px] font-semibold py-0.5">
                          <Clock className="h-2.5 w-2.5" /> {t('contentTypes.pendingBadge', { count: ctPendingCounts[ct.id] })}
                        </Badge>
                      )}
                      <Badge variant="secondary">{t('entryCount', { count: ctEntryCounts[ct.id] ?? 0 })}</Badge>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="bg-sidebar">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-semibold flex items-center gap-2">
              <Clock className="h-4 w-4 text-muted-foreground" /> {t('recentEntries.title')}
            </CardTitle>
            <Button variant="ghost" size="sm" className="gap-1 text-xs" onClick={() => router.push('/pages')}>
              {t('viewAll')} <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </CardHeader>
          <CardContent>
            {loading ? (
              <div className="space-y-2">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-10 w-full" />)}</div>
            ) : entries.length === 0 ? (
              <div className="py-8 text-center text-sm text-muted-foreground">
                {t('recentEntries.empty')}{' '}
                <button className="text-primary underline underline-offset-2" onClick={() => router.push('/pages/new')}>{t('createOne')}</button>
              </div>
            ) : (
              <div className="space-y-1">
                {[...entries]
                  .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
                  .slice(0, 6)
                  .map((entry) => (
                    <div
                      key={entry.id}
                      className="flex items-center justify-between px-3 py-2.5 rounded-md hover:bg-muted/50 cursor-pointer transition-colors"
                      onClick={() => router.push(`/pages/${entry.id}/edit`)}
                    >
                      <div className="flex items-center gap-2.5">
                        <div className="size-2 rounded-full bg-blue-400/70" />
                        <span className="text-sm font-medium font-mono">{entry.slug}</span>
                      </div>
                      <span className="text-xs text-muted-foreground">
                        {new Date(entry.createdAt).toLocaleDateString(locale)}
                      </span>
                    </div>
                  ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* ── Forms + Recent Submissions ── */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">

        {/* Forms breakdown */}
        <Card className="bg-sidebar">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-semibold flex items-center gap-2">
              <ClipboardList className="h-4 w-4 text-muted-foreground" /> {t('forms.title')}
            </CardTitle>
            <Button variant="ghost" size="sm" className="gap-1 text-xs" onClick={() => router.push('/forms')}>
              {t('viewAll')} <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </CardHeader>
          <CardContent>
            {loading ? (
              <div className="space-y-2">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-10 w-full" />)}</div>
            ) : forms.length === 0 ? (
              <div className="py-8 text-center text-sm text-muted-foreground">
                {t('forms.empty')}{' '}
                <button className="text-primary underline underline-offset-2" onClick={() => router.push('/forms/new')}>{t('createOne')}</button>
              </div>
            ) : (
              <div className="space-y-1">
                {forms.map((form) => (
                  <div
                    key={form.id}
                    className="flex items-center justify-between px-3 py-2.5 rounded-md hover:bg-muted/50 cursor-pointer transition-colors"
                    onClick={() => router.push(`/forms/${form.id}/submissions`)}
                  >
                    <div className="flex items-center gap-2.5">
                      {form.isActive
                        ? <ToggleRight className="h-4 w-4 text-emerald-400 shrink-0" />
                        : <ToggleLeft  className="h-4 w-4 text-muted-foreground/40 shrink-0" />}
                      <span className="text-sm font-medium">{form.name}</span>
                      <span className="text-xs text-muted-foreground">{t('fieldCount', { count: form.fields.length })}</span>
                    </div>
                    <Badge variant="secondary">{t('forms.submissionCount', { count: form._count.submissions })}</Badge>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Recent Submissions */}
        <Card className="bg-sidebar">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-semibold flex items-center gap-2">
              <Inbox className="h-4 w-4 text-muted-foreground" /> {t('recentSubmissions.title')}
            </CardTitle>
            <Button variant="ghost" size="sm" className="gap-1 text-xs" onClick={() => router.push(recentSubs[0] ? `/forms/${recentSubs[0].form.id}/submissions` : '/forms')}>
              {t('viewAll')} <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </CardHeader>
          <CardContent>
            {loading ? (
              <div className="space-y-2">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-10 w-full" />)}</div>
            ) : recentSubs.length === 0 ? (
              <div className="py-8 text-center text-sm text-muted-foreground">
                {t('recentSubmissions.empty')}
              </div>
            ) : (
              <div className="space-y-1">
                {recentSubs.map((sub) => (
                  <div
                    key={sub.id}
                    className="flex items-center justify-between px-3 py-2.5 rounded-md hover:bg-muted/50 cursor-pointer transition-colors"
                    onClick={() => router.push(`/forms/${sub.form.id}/submissions`)}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="size-2 rounded-full bg-violet-400/70 shrink-0" />
                      <span className="text-sm font-medium truncate">{subPreview(sub.data)}</span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0 ml-2">
                      <Badge variant="outline" className="text-xs">{sub.form.name}</Badge>
                      <span className="text-xs text-muted-foreground">
                        {new Date(sub.createdAt).toLocaleDateString(locale)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* ── API Endpoints ── */}
      {(loading || contentTypes.length > 0) && (
        <Card className="bg-sidebar">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-semibold flex items-center gap-2">
              <Globe className="h-4 w-4 text-muted-foreground" /> {t('endpoints.title')}
            </CardTitle>
            <Button variant="ghost" size="sm" className="gap-1 text-xs" onClick={() => router.push('/docs')}>
              {t('endpoints.fullDocs')} <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </CardHeader>
          <CardContent>
            {loading ? (
              <div className="space-y-2">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-9 w-full" />)}</div>
            ) : contentTypes.length === 0 ? (
              <div className="py-8 text-center text-sm text-muted-foreground">
                {t('contentTypes.empty')}{' '}
                <button className="text-primary underline underline-offset-2" onClick={() => router.push('/content-types/new')}>{t('createOne')}</button>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap gap-1.5 mb-4">
                  {contentTypes.map((ct) => (
                    <button
                      key={ct.id}
                      onClick={() => setSelectedCT(ct)}
                      className={`px-3 py-1 rounded-md text-xs font-medium border transition-colors ${
                        selectedCT?.id === ct.id
                          ? 'bg-primary text-primary-foreground border-primary'
                          : 'border-border text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {ct.name.replace(/_/g, ' ')}
                    </button>
                  ))}
                </div>
                {selectedCT && (
                  <div className="rounded-lg border border-border overflow-hidden">
                    {[
                      { methodKey: 'list',   method: 'GET',    path: `/api/${selectedCT.name.replace(/_/g, '-')}`,        auth: false },
                      { methodKey: 'read',   method: 'GET',    path: `/api/${selectedCT.name.replace(/_/g, '-')}/{slug}`, auth: false },
                      { methodKey: 'create', method: 'POST',   path: `/api/${selectedCT.name.replace(/_/g, '-')}`,        auth: true  },
                      { methodKey: 'update', method: 'PUT',    path: `/api/${selectedCT.name.replace(/_/g, '-')}/{slug}`, auth: true  },
                      { methodKey: 'delete', method: 'DELETE', path: `/api/${selectedCT.name.replace(/_/g, '-')}/{slug}`, auth: true  },
                    ].map(({ methodKey, method, path, auth }) => {
                      const allowed = selectedCT.allowedMethods === null || selectedCT.allowedMethods.includes(methodKey);
                      const fullUrl = `${origin}${path}`;
                      const copied  = copiedUrl === fullUrl;
                      const colors: Record<string, string> = {
                        GET: 'text-emerald-400', POST: 'text-blue-400',
                        PUT: 'text-amber-400',   DELETE: 'text-red-400',
                      };
                      return (
                        <div
                          key={methodKey}
                          className={`flex items-center gap-3 px-3 py-2.5 border-b border-border last:border-0 transition-colors group ${allowed ? 'hover:bg-muted/30' : 'opacity-35'}`}
                        >
                          <span className={`text-xs font-bold font-mono w-14 shrink-0 ${allowed ? colors[method] : 'text-muted-foreground'}`}>{method}</span>
                          <code className="text-xs font-mono text-foreground flex-1 truncate">{path}</code>
                          {!allowed && <span className="text-[10px] text-muted-foreground border border-border rounded px-1.5 py-0.5 shrink-0">{tc('disabled')}</span>}
                          {allowed && auth && <span className="text-[10px] text-muted-foreground border border-border rounded px-1.5 py-0.5 shrink-0">{t('endpoints.auth')}</span>}
                          {allowed && (
                            <button
                              onClick={() => copyUrl(fullUrl)}
                              className="opacity-0 group-hover:opacity-100 transition-opacity p-1 rounded hover:bg-muted shrink-0"
                              title={t('endpoints.copyUrl')}
                            >
                              {copied
                                ? <Check className="h-3.5 w-3.5 text-green-400" />
                                : <Copy  className="h-3.5 w-3.5 text-muted-foreground" />}
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </CardContent>
        </Card>
      )}

      {/* ── Recent Media ── */}
      {(loading || recentMedia.length > 0) && (
        <Card className="bg-sidebar">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-semibold flex items-center gap-2">
              <Image className="h-4 w-4 text-muted-foreground" /> {t('recentMedia.title')}
            </CardTitle>
            <Button variant="ghost" size="sm" className="gap-1 text-xs" onClick={() => router.push('/media')}>
              {t('viewAll')} <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </CardHeader>
          <CardContent>
            {loading ? (
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-3">
                {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="aspect-square rounded-md" />)}
              </div>
            ) : (
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-3">
                {recentMedia.map((file) => (
                  <div
                    key={file.id}
                    className="aspect-square rounded-md overflow-hidden border bg-muted cursor-pointer hover:opacity-80 transition-opacity"
                    onClick={() => router.push('/media')}
                    title={file.filename}
                  >
                    {file.mimetype?.startsWith('image/') ? (
                      <img src={file.url} alt={file.filename} className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-xs text-muted-foreground font-mono px-1 text-center">
                        {file.filename.split('.').pop()?.toUpperCase()}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
