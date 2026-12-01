'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import { useTranslations, useFormatter } from 'use-intl';
import { AlertCircle, AlertTriangle, ChevronRight, Info, Loader2, Play } from 'lucide-react';
import api from '@/lib/axios';
import { apiErrorMessage } from '@/lib/api-error';
import { useAccess } from '@/lib/use-access';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';

/** Mirrors AUDIT_ISSUES in backend/src/seo/seo-audit.service.ts (order = how they're listed). */
const ISSUES = {
  missing_title: 'error',
  missing_description: 'error',
  duplicate_title: 'error',
  missing_image: 'warning',
  duplicate_description: 'warning',
  title_too_short: 'warning',
  title_too_long: 'warning',
  description_too_short: 'warning',
  description_too_long: 'warning',
  no_seo_title: 'warning',
  no_seo_description: 'warning',
  keyword_not_in_title: 'warning',
  keyword_not_in_description: 'warning',
  duplicate_keyword: 'warning',
} as const;
type Issue = keyof typeof ISSUES;

interface AuditPage { entryId: number; contentType: string; slug: string; locale: string; url: string; title: string; issues: Issue[] }
interface AuditRun {
  id: number;
  score: number;
  pages: number;
  issues: number;
  createdAt: string;
  summary: {
    issues: Partial<Record<Issue, number>>;
    types: Array<{ id: number; name: string; displayName: string | null; noUrlPattern: boolean; noJsonLd: boolean }>;
    noIndex: number;
    websiteUrl: string;
  };
  details: AuditPage[];
}
interface HistoryRow { id: number; score: number; pages: number; issues: number; createdAt: string }

const scoreTone = (s: number) => (s >= 90 ? 'text-emerald-500' : s >= 70 ? 'text-amber-500' : 'text-destructive');
const ringTone = (s: number) => (s >= 90 ? 'stroke-emerald-500' : s >= 70 ? 'stroke-amber-500' : 'stroke-destructive');

function ScoreRing({ score }: { score: number }) {
  const r = 34;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative h-24 w-24 shrink-0" data-testid="seo-score">
      <svg viewBox="0 0 80 80" className="h-24 w-24 -rotate-90">
        <circle cx="40" cy="40" r={r} className="fill-none stroke-muted" strokeWidth="7" />
        <circle cx="40" cy="40" r={r} className={cn('fill-none transition-all', ringTone(score))} strokeWidth="7" strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - score / 100)} />
      </svg>
      <span className={cn('absolute inset-0 flex items-center justify-center text-2xl font-semibold tabular-nums', scoreTone(score))}>{score}</span>
    </div>
  );
}

/** SEO page: the site audit — score, problems by kind (with the pages), type notes and history. */
export function SeoAudit() {
  const t = useTranslations('seo');
  const format = useFormatter();
  const { canEdit } = useAccess();
  const [run, setRun] = useState<AuditRun | null | undefined>(undefined);
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [running, setRunning] = useState(false);
  const [openIssue, setOpenIssue] = useState<Issue | null>(null);

  const load = async () => {
    const [latest, hist] = await Promise.all([api.get('/seo/audit'), api.get('/seo/audit/history')]);
    setRun(latest.data || null);
    setHistory(hist.data ?? []);
  };
  useEffect(() => {
    load().catch((err) => { setRun(null); toast.error(apiErrorMessage(err, t('toasts.loadFailed'))); });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const start = async () => {
    setRunning(true);
    try {
      await api.post('/seo/audit');
      await load();
      toast.success(t('toasts.auditDone'));
    } catch (err) {
      toast.error(apiErrorMessage(err, t('toasts.auditFailed')));
    } finally {
      setRunning(false);
    }
  };

  const issueRows = useMemo(() => {
    if (!run) return [];
    return (Object.keys(ISSUES) as Issue[])
      .map((k) => ({ key: k, count: run.summary.issues?.[k] ?? 0, pages: run.details.filter((p) => p.issues.includes(k)) }))
      .filter((r) => r.count > 0);
  }, [run]);

  const previous = history.find((h) => run && h.id < run.id);
  const delta = run && previous ? run.score - previous.score : null;

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0">
        <div>
          <CardTitle>{t('audit.title')}</CardTitle>
          <CardDescription>{t('audit.description')}</CardDescription>
        </div>
        {canEdit('seo') && (
          <Button type="button" size="sm" onClick={start} disabled={running} data-testid="seo-run-audit">
            {running ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Play className="mr-1.5 h-3.5 w-3.5" />}
            {run ? t('audit.runAgain') : t('audit.run')}
          </Button>
        )}
      </CardHeader>
      <CardContent className="space-y-5">
        {run === undefined ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /></div>
        ) : run === null ? (
          <p className="text-sm text-muted-foreground">{t('audit.never')}</p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-5">
              <ScoreRing score={run.score} />
              <div className="space-y-1 text-sm">
                <p className="font-medium">
                  {t('audit.summary', { pages: run.pages, issues: run.issues })}
                  {delta !== null && delta !== 0 && (
                    <span className={cn('ml-2 text-xs', delta > 0 ? 'text-emerald-500' : 'text-destructive')}>
                      {delta > 0 ? '▲' : '▼'} {Math.abs(delta)}
                    </span>
                  )}
                </p>
                <p className="text-xs text-muted-foreground">
                  {t('audit.checkedAt', { when: format.dateTime(new Date(run.createdAt), { dateStyle: 'medium', timeStyle: 'short' }) })}
                  {' · '}{run.summary.websiteUrl}
                </p>
                {run.summary.noIndex > 0 && <p className="text-xs text-muted-foreground">{t('audit.noIndex', { count: run.summary.noIndex })}</p>}
              </div>
            </div>

            {/* Problems by kind */}
            {issueRows.length === 0 ? (
              <p className="text-sm text-emerald-600 dark:text-emerald-400">{t('audit.allGood')}</p>
            ) : (
              <ul className="divide-y rounded-md border" data-testid="seo-issues">
                {issueRows.map((row) => {
                  const error = ISSUES[row.key] === 'error';
                  const open = openIssue === row.key;
                  return (
                    <li key={row.key}>
                      <button type="button" onClick={() => setOpenIssue(open ? null : row.key)}
                        className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left text-sm hover:bg-muted/40">
                        {error ? <AlertCircle className="h-4 w-4 shrink-0 text-destructive" /> : <AlertTriangle className="h-4 w-4 shrink-0 text-amber-500" />}
                        <span className="min-w-0 flex-1">
                          <span className="font-medium">{t(`issues.${row.key}.label`)}</span>
                          <span className="block text-xs text-muted-foreground">{t(`issues.${row.key}.hint`)}</span>
                        </span>
                        <span className="shrink-0 rounded bg-secondary px-1.5 py-0.5 text-xs tabular-nums">{t('audit.pageCount', { count: row.count })}</span>
                        <ChevronRight className={cn('h-4 w-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-90')} />
                      </button>
                      {open && (
                        <ul className="max-h-72 overflow-y-auto border-t bg-muted/20">
                          {row.pages.map((p) => (
                            <li key={p.entryId} className="flex items-center gap-2 px-3 py-1.5 pl-9 text-xs">
                              <span className="shrink-0 rounded bg-secondary px-1.5 py-0.5 text-[10px] text-muted-foreground">{p.contentType}</span>
                              <Link href={`/pages/${p.entryId}/edit`} className="min-w-0 truncate hover:underline">{p.title || p.slug}</Link>
                              <span className="ml-auto shrink-0 font-mono text-[10px] uppercase text-muted-foreground">{p.locale}</span>
                            </li>
                          ))}
                          {row.pages.length < row.count && (
                            <li className="px-3 py-1.5 pl-9 text-[10px] text-muted-foreground">{t('audit.morePages', { count: row.count - row.pages.length })}</li>
                          )}
                        </ul>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}

            {/* Content type notes */}
            {run.summary.types?.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-muted-foreground">{t('audit.typesTitle')}</p>
                <ul className="space-y-1">
                  {run.summary.types.map((ct) => (
                    <li key={ct.id} className="flex items-start gap-2 text-xs">
                      <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-500" />
                      <span>
                        <Link href={`/content-types/${ct.id}/edit`} className="font-medium hover:underline">{ct.displayName || ct.name}</Link>
                        {': '}
                        {[ct.noUrlPattern && t('audit.noUrlPattern'), ct.noJsonLd && t('audit.noJsonLd')].filter(Boolean).join(' · ')}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* History */}
            {history.length > 1 && (
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-muted-foreground">{t('audit.history')}</p>
                <div className="flex h-16 items-end gap-1" data-testid="seo-history">
                  {[...history].reverse().slice(-30).map((h) => (
                    <div key={h.id} title={`${format.dateTime(new Date(h.createdAt), { dateStyle: 'medium', timeStyle: 'short' })}: ${h.score}`}
                      className={cn('w-3 rounded-sm', h.score >= 90 ? 'bg-emerald-500/70' : h.score >= 70 ? 'bg-amber-500/70' : 'bg-destructive/70')}
                      style={{ height: `${Math.max(6, h.score)}%` }} />
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
