'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft, ChevronRight, Inbox, Download, Loader2, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/axios';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { SearchInput } from '@/components/ui/search-input';
import { Pagination } from '@/components/ui/data-table';
import { Badge } from '@/components/ui/badge';
import { isSubmittedFile, summarize, toCsv, downloadCsv, CsvField, SubmittedFile } from '../../_components/submission-format';
import { useTranslations } from 'use-intl';
import { FoldPanel } from '@/components/FoldPanel';
import { cn } from '@/lib/utils';
import { downloadBlob } from '@/lib/download';
import { PAGE_SIZES, usePageSize } from '@/lib/use-page-size';
import { ButtonLink } from '@/components/ButtonLink';
import { Checkbox } from '@/components/ui/checkbox';
import { useAuth } from '@/context/AuthContext';
import { canEdit as canEditModule } from '@/lib/access';
import { apiErrorMessage } from '@/lib/api-error';
import {
  AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogFooter,
  AlertDialogTitle, AlertDialogDescription, AlertDialogAction, AlertDialogCancel,
} from '@/components/ui/alert-dialog';

interface Submission {
  id: number;
  data: Record<string, unknown>;
  ip: string | null;
  createdAt: string;
}

interface FormMeta {
  id: number;
  name: string;
  slug: string;
  fields: CsvField[];
}

/** Render a submission value that may be nested (object / array / array-of-objects). */
function SubmissionValue({ value }: { value: unknown }) {
  const t = useTranslations('forms');
  const tc = useTranslations('common');
  if (value === null || value === undefined || value === '') {
    return <span className="text-muted-foreground/40 italic">{t('submissions.empty')}</span>;
  }
  if (typeof value === 'boolean') {
    return <Badge variant={value ? 'default' : 'outline'} className="text-xs">{value ? tc('yes') : tc('no')}</Badge>;
  }
  if (Array.isArray(value)) {
    const allScalar = value.every((x) => x === null || typeof x !== 'object');
    if (allScalar) {
      return (
        <span className="flex flex-wrap gap-1">
          {value.map((x, i) => <Badge key={i} variant="secondary" className="text-xs font-normal">{String(x)}</Badge>)}
        </span>
      );
    }
    return (
      <div className="space-y-1.5">
        {value.map((item, i) => (
          <div key={i} className="rounded border bg-background/60 p-2">
            <p className="text-[10px] text-muted-foreground mb-1">#{i + 1}</p>
            <SubmissionValue value={item} />
          </div>
        ))}
      </div>
    );
  }
  if (typeof value === 'object') {
    return (
      <div className="space-y-1 pl-2 border-l-2 border-border/60">
        {Object.entries(value as Record<string, unknown>).map(([k, v]) => (
          <div key={k} className="text-sm">
            <span className="text-xs text-muted-foreground">{k}: </span>
            <SubmissionValue value={v} />
          </div>
        ))}
      </div>
    );
  }
  return <span className="text-sm break-words">{String(value)}</span>;
}

/** Files need the admin's token, so they're fetched here rather than linked. */
function FileDownload({ formId, submissionId, file }: { formId: string; submissionId: number; file: SubmittedFile }) {
  const t = useTranslations('forms');
  const download = async () => {
    try {
      const res = await api.get(`/forms/${formId}/submissions/${submissionId}/files/${file.fileId}`, { responseType: 'blob' });
      downloadBlob(res.data, file.filename);
    } catch {
      toast.error(t('submissions.fileDownloadFailed'));
    }
  };
  return (
    <Button type="button" variant="outline" size="sm" className="gap-1.5 max-w-full" onClick={download}>
      <Download className="h-3.5 w-3.5 shrink-0" />
      <span className="truncate">{file.filename}</span>
    </Button>
  );
}


export default function SubmissionsPage() {
  const t = useTranslations('forms');
  const tc = useTranslations('common');
  const params    = useParams();
  const id        = params?.id as string;
  const router    = useRouter();
  const [form,    setForm]    = useState<FormMeta | null>(null);
  const [rows,    setRows]    = useState<Submission[]>([]);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState<number | null>(null);
  const [search,  setSearch]  = useState('');
  const [page,    setPage]    = useState(1);
  const [PAGE_SIZE, setPageSize] = usePageSize('submissions_page_size');
  const { user } = useAuth();
  const canEdit = canEditModule(user, 'forms');
  const [selected, setSelected] = useState<Set<number>>(new Set());
  // Ids waiting for the "delete permanently?" answer; null = dialog closed.
  const [confirmIds, setConfirmIds] = useState<number[] | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    // Every submission: search and paging below work on the whole list.
    const loadAll = async () => {
      const all: Submission[] = [];
      for (let p = 1, pages = 1; p <= pages; p++) {
        const res = await api.get(`/forms/${id}/submissions`, { params: { page: p, limit: 200 } });
        all.push(...res.data.data);
        pages = res.data.meta.totalPages;
      }
      return all;
    };
    Promise.allSettled([
      api.get(`/forms/${id}`),
      loadAll(),
    ]).then(([formRes, subRes]) => {
      if (formRes.status === 'fulfilled') setForm(formRes.value.data);
      if (subRes.status === 'fulfilled')  setRows(subRes.value);
      else toast.error(t('submissions.loadFailed'));
    }).finally(() => setLoading(false));
  }, [id]);

  useEffect(() => { setPage(1); }, [search]);

  const filtered = rows.filter((r) => {
    const values = Object.values(r.data).join(' ').toLowerCase();
    return values.includes(search.toLowerCase());
  });
  const paginated = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  // Column headers: use form fields if available, else derive from first row
  const columns: string[] = form?.fields.map((f) => f.name) ??
    (rows[0] ? Object.keys(rows[0].data) : []);

  const labelFor = (key: string) => {
    const f = form?.fields.find((f) => f.name === key);
    return f?.label ?? key.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  };

  const toggle = (rowId: number, on: boolean) => setSelected((prev) => {
    const next = new Set(prev);
    if (on) next.add(rowId); else next.delete(rowId);
    return next;
  });
  const pageAllSelected = paginated.length > 0 && paginated.every((r) => selected.has(r.id));
  const togglePage = (on: boolean) => setSelected((prev) => {
    const next = new Set(prev);
    for (const r of paginated) { if (on) next.add(r.id); else next.delete(r.id); }
    return next;
  });

  const deleteConfirmed = async () => {
    if (!confirmIds) return;
    setDeleting(true);
    try {
      const res = await api.post(`/forms/${id}/submissions/delete`, { ids: confirmIds });
      const gone = new Set<number>(res.data.ids);
      setRows((prev) => prev.filter((r) => !gone.has(r.id)));
      setSelected((prev) => new Set([...prev].filter((x) => !gone.has(x))));
      if (expanded !== null && gone.has(expanded)) setExpanded(null);
      toast.success(t('submissions.deleted', { count: gone.size }));
      setConfirmIds(null);
    } catch (err) {
      toast.error(apiErrorMessage(err, t('submissions.deleteFailed')));
    } finally {
      setDeleting(false);
    }
  };

  // Keep the page in range after rows disappear.
  useEffect(() => {
    const last = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    if (page > last) setPage(last);
  }, [filtered.length, PAGE_SIZE, page]);

  const gridColumns = `${canEdit ? '28px ' : ''}1fr repeat(${Math.min(columns.length, 3)}, 1fr) 120px 32px`;

  const handleExport = () => {
    if (filtered.length === 0) { toast.error(t('submissions.nothingToExport')); return; }
    const csv = toCsv(form?.fields, filtered);
    downloadCsv(`${form?.slug ?? 'submissions'}-${new Date().toISOString().slice(0, 10)}.csv`, csv);
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center gap-3 flex-wrap">
        <ButtonLink
          href="/forms"
          variant="ghost"
          size="sm"
          className="gap-1.5 text-muted-foreground"
        >
          <ArrowLeft className="h-4 w-4" /> {t('submissions.backToForms')}
        </ButtonLink>
        {form && (
          <>
            <span className="text-muted-foreground/40">/</span>
            <span className="text-sm font-medium">{form.name}</span>
            <Badge variant="secondary" className="font-mono text-xs">{form.slug}</Badge>
          </>
        )}
        <div className="ml-auto flex items-center gap-2">
          <SearchInput
            placeholder={t('submissions.searchPlaceholder')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {canEdit && selected.size > 0 && (
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5 text-destructive hover:text-destructive hover:bg-destructive/10"
              onClick={() => setConfirmIds([...selected])}
            >
              <Trash2 className="h-4 w-4" /> {t('submissions.deleteSelected', { count: selected.size })}
            </Button>
          )}
          <Button variant="outline" size="sm" className="gap-1.5" onClick={handleExport} disabled={loading || rows.length === 0}>
            <Download className="h-4 w-4" /> {t('submissions.exportCsv')}
          </Button>
        </div>
      </div>

      {/* Stats bar */}
      {!loading && (
        <p className="text-xs text-muted-foreground">
          {search
            ? t('submissions.countMatching', { count: filtered.length, search })
            : t('submissions.count', { count: filtered.length })}
        </p>
      )}

      {/* Empty / loading */}
      {loading && (
        <div className="space-y-2">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </div>
      )}

      {!loading && rows.length === 0 && (
        <div className="flex flex-col items-center py-24 text-center text-muted-foreground">
          <Inbox className="h-10 w-10 mb-3 opacity-30" />
          <p className="text-sm font-medium">{t('submissions.noneTitle')}</p>
          <p className="text-xs mt-1">{t('submissions.noneDescription')}</p>
        </div>
      )}

      {/* Table */}
      {!loading && paginated.length > 0 && (
        <div className="rounded-lg border overflow-hidden">
          {/* Header row */}
          <div className="grid bg-muted/50 border-b text-xs font-semibold uppercase tracking-wide text-muted-foreground px-4 py-2"
            style={{ gridTemplateColumns: gridColumns }}
          >
            {canEdit && (
              <span className="flex items-center">
                <Checkbox
                  checked={pageAllSelected}
                  onCheckedChange={(v) => togglePage(v === true)}
                  aria-label={t('submissions.selectPage')}
                />
              </span>
            )}
            {columns.slice(0, 3).map((col) => (
              <span key={col}>{labelFor(col)}</span>
            ))}
            <span>{t('submissions.date')}</span>
            <span />
          </div>

          {/* Data rows */}
          {paginated.map((row) => {
            const isOpen = expanded === row.id;
            return (
              <div key={row.id} className="border-b last:border-0">
                {/* Summary row */}
                <div
                  className="grid items-center px-4 py-3 hover:bg-muted/30 cursor-pointer transition-colors"
                  style={{ gridTemplateColumns: gridColumns }}
                  onClick={() => setExpanded(isOpen ? null : row.id)}
                >
                  {canEdit && (
                    // Its own click target: ticking a row must not open it.
                    <span className="flex items-center" onClick={(e) => e.stopPropagation()}>
                      <Checkbox
                        checked={selected.has(row.id)}
                        onCheckedChange={(v) => toggle(row.id, v === true)}
                        aria-label={t('submissions.selectRow')}
                      />
                    </span>
                  )}
                  {columns.slice(0, 3).map((col) => {
                    const v = row.data[col];
                    const text = summarize(v);
                    return (
                      <span key={col} className="text-sm truncate pr-4">
                        {v === null || v === undefined || text === ''
                          ? <span className="text-muted-foreground/40">—</span>
                          : typeof v === 'boolean'
                            ? <Badge variant={v ? 'default' : 'outline'} className="text-xs">{v ? tc('yes') : tc('no')}</Badge>
                            : text.length > 50 ? text.slice(0, 50) + '…' : text}
                      </span>
                    );
                  })}
                  <span className="text-xs text-muted-foreground">
                    {new Date(row.createdAt).toLocaleString()}
                  </span>
                  <ChevronRight className={cn('h-4 w-4 text-muted-foreground transition-transform duration-200', isOpen && 'rotate-90')} />
                </div>

                {/* Expanded detail */}
                <FoldPanel open={isOpen} lazy>
                  <div className="px-4 pb-4 bg-muted/10 border-t">
                    <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {Object.entries(row.data).map(([key, val]) => (
                        <div key={key} className="space-y-0.5">
                          <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">
                            {labelFor(key)}
                          </p>
                          <div className="text-sm break-words">
                            {isSubmittedFile(val)
                              ? <FileDownload formId={String(id)} submissionId={row.id} file={val} />
                              : <SubmissionValue value={val} />}
                          </div>
                        </div>
                      ))}
                      {row.ip && (
                        <div className="space-y-0.5">
                          <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">IP</p>
                          <p className="text-sm font-mono text-muted-foreground">{row.ip}</p>
                        </div>
                      )}
                    </div>
                    {canEdit && (
                      <div className="mt-4 flex justify-end">
                        <Button
                          variant="outline"
                          size="sm"
                          className="gap-1.5 text-destructive hover:text-destructive hover:bg-destructive/10"
                          onClick={() => setConfirmIds([row.id])}
                        >
                          <Trash2 className="h-3.5 w-3.5" /> {t('submissions.deleteOne')}
                        </Button>
                      </div>
                    )}
                  </div>
                </FoldPanel>
              </div>
            );
          })}
        </div>
      )}

      <AlertDialog open={confirmIds !== null} onOpenChange={(open) => { if (!open && !deleting) setConfirmIds(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('submissions.deleteConfirmTitle', { count: confirmIds?.length ?? 0 })}</AlertDialogTitle>
            <AlertDialogDescription>{t('submissions.deleteConfirmDescription', { count: confirmIds?.length ?? 0 })}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>{tc('cancel')}</AlertDialogCancel>
            <Button variant="destructive" disabled={deleting} onClick={deleteConfirmed}>
              {deleting && <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />}
              {tc('delete')}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Pagination total={filtered.length} page={page} pageSize={PAGE_SIZE} onPage={setPage} pageSizes={PAGE_SIZES} onPageSize={(n) => { setPageSize(n); setPage(1); }} />
    </div>
  );
}
