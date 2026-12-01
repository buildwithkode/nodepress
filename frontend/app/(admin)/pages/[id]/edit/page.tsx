'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter, useParams } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { useTranslations } from 'use-intl';
import {
  ArrowLeft,
  ChevronRight,
  Search,
  Eye,
  Copy,
  CopyPlus,
  Check,
  ThumbsUp,
  Undo2,
  History,
  RotateCcw,
  Loader2,
  Braces,
  PanelRight,
  WrapText,
  ExternalLink,
  Rocket,
  Sparkles,
  Shield,
  Settings,
  Users,
  Lock,
  Unlock,
  AlertTriangle,
  Languages,
  CopyCheck,
  Plus,
  X,
  Clock,
  CalendarOff,
  Package,
  MonitorPlay,
} from 'lucide-react';
import { useLeaveGuard } from '@/lib/useLeaveGuard';
import { useEntryPresence } from '@/lib/useEntryPresence';
import { setPresenceDetail } from '@/lib/presence-detail';
import { useLocales, loadLocales, localeLabel } from '@/lib/locales';
import api from '@/lib/axios';
import { highlightCode } from '@/lib/highlight';
import { useAuth } from '@/context/AuthContext';
import { useAccess } from '@/lib/use-access';
import { STICKY_HEADER, STICKY_PANE_ROW, MAIN_PANE, SIDE_PANE, SIDE_PANE_BODY, paneWidth, isNarrowScreen } from '@/components/SidePane';
import { useStickyHeader } from '@/lib/use-sticky-header';
import { AddToReleaseDialog } from '@/components/AddToReleaseDialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { DateTimePicker } from '@/components/ui/date-time-picker';
import { Separator } from '@/components/ui/separator';
import { Skeleton } from '@/components/ui/skeleton';
import { Card, CardContent, CardFooter, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { cn, ctLabel, formatSlugInput, cleanSlug } from '@/lib/utils';
import DynamicFormField from '../../DynamicFormField';
import { SchemaFormFields } from '../../SchemaFormFields';
import { AiDraftButton } from '@/components/AiAssist';
import { LivePreviewPane, focusEntryField } from '@/components/LivePreviewPane';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { withCondition } from '@/components/ConditionalField';
import { pruneEntryData } from '@/lib/prune-entry-data';
import { entrySnapshot } from '@/lib/entry-snapshot';
import { FoldPanel } from '@/components/FoldPanel';
import { EntryReviewNotes } from '@/components/EntryReviewNotes';
import { ShareEntryDialog } from '@/components/ShareEntryDialog';
import { SendBackDialog } from '@/components/SendBackDialog';
import { apiErrorMessage } from '@/lib/api-error';

interface Field { name: string; type: string; options?: any; label?: string }
interface ContentType { id: number; name: string; displayName?: string | null; schema: Field[]; previewUrl?: string | null }
interface TranslationItem {
  id: number;
  locale: string;
  status: string;
  updatedAt: string;
}
interface Entry {
  id: number;
  slug: string;
  status: string;
  locale?: string;
  contentTypeId: number;
  data: Record<string, any>;
  seo?: { title?: string; description?: string; image?: string; noIndex?: boolean } | null;
  publishAt?: string | null;
  unpublishAt?: string | null;
  translations?: TranslationItem[];
}

function toLocalDatetimeString(dateStr?: string | null): string {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Status colour on the language tabs. */
const STATUS_DOT: Record<string, string> = {
  published: 'bg-emerald-500',
  staging: 'bg-purple-500',
  pending_review: 'bg-blue-500',
  draft: 'bg-amber-500',
  archived: 'bg-muted-foreground/50',
};

export default function EditEntryPage() {
  const t = useTranslations('entryEditor');
  const tc = useTranslations('common');
  const router = useRouter();
  const params = useParams() ?? {};
  const id = (params.id ?? '') as string;
  const { user: me } = useAuth();
  const access = useAccess();
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [entry, setEntry] = useState<Entry | null>(null);
  const [contentType, setContentType] = useState<ContentType | null>(null);
  const [status, setStatus] = useState<string>('published');
  const [locale, setLocale] = useState<string>('en');
  // Enabled content languages (Settings → Languages). Existing translations in
  // a language that was later disabled still show in the switcher.
  const localesConfig = useLocales();
  const defaultLocale = localesConfig?.defaultLocale ?? 'en';
  const SUPPORTED_LOCALES = (localesConfig?.locales ?? [locale]).map((code) => ({ code, label: localeLabel(code) }));
  const [seoOpen, setSeoOpen] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewCopied, setPreviewCopied] = useState(false);

  // Real-time Collaborative Presence & Soft-Locking
  const {
    activeUsers,
    lock,
    isLockedByOther,
    hasLock,
    takeoverLock,
  } = useEntryPresence(id ? parseInt(id, 10) : null, me?.id);

  // Multilingual translations and live reference state
  const [translations, setTranslations] = useState<TranslationItem[]>([]);
  const [creatingTranslation, setCreatingTranslation] = useState(false);
  const [sidePanel, setSidePanel] = useState<'none' | 'reference' | 'json' | 'live'>('json');
  // Phones start with the side pane closed: the form comes first.
  useEffect(() => { if (isNarrowScreen()) setSidePanel('none'); }, []);

  // Others see which entry this tab is editing (top bar, Online now)
  useEffect(() => {
    setPresenceDetail(entry && contentType
      ? { type: contentType.displayName || contentType.name, slug: entry.slug, locale: entry.locale }
      : null);
  }, [entry?.slug, entry?.locale, contentType?.name, contentType?.displayName]);
  useEffect(() => () => setPresenceDetail(null), []);
  const tp = useTranslations('preview');
  const focusField = useCallback((field: string) => { focusEntryField(containerRef.current, field); }, []);
  const [baseLocale, setBaseLocale] = useState('en');
  const [baseEntry, setBaseEntry] = useState<Entry | null>(null);
  const [loadingBase, setLoadingBase] = useState(false);

  // Split pane sizing & drag
  const [jsonCopied, setJsonCopied] = useState(false);
  const [jsonWrap, setJsonWrap] = useState(true);
  const [leftPct, setLeftPct] = useState(58);
  const containerRef = useRef<HTMLDivElement>(null);
  const { stickyHeaderRef, paneRowStyle } = useStickyHeader();

  const onDragStart = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    const onMove = (ev: MouseEvent) => {
      if (!containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      const pct = ((ev.clientX - rect.left) / rect.width) * 100;
      setLeftPct(Math.min(Math.max(pct, 30), 75));
    };
    const onUp = () => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
    };
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  }, []);

  // Version history
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [versions, setVersions] = useState<any[]>([]);
  const [versionsLoading, setVersionsLoading] = useState(false);
  const [restoringVersion, setRestoringVersion] = useState<number | null>(null);

  // SEO fields
  const [seoTitle, setSeoTitle] = useState('');
  const [seoDescription, setSeoDescription] = useState('');
  const [seoImage, setSeoImage] = useState('');
  const [seoNoIndex, setSeoNoIndex] = useState(false);
  const [publishAt, setPublishAt] = useState('');
  const [unpublishAt, setUnpublishAt] = useState('');

  const { register, control, handleSubmit, reset, setValue, watch, getValues, formState: { errors } } = useForm<Record<string, any>>();

  // ── Unsaved changes ───────────────────────────────────────────────────────
  // Nothing saves on its own: only Update does (and switching language, which
  // saves first). The form is compared with what was loaded or last saved to
  // show "Unsaved changes" and to warn before leaving the page.
  const watchedValues = watch(); // re-renders on every change, so the marker stays current
  const watchedSlug = watch('slug') || '';
  const previewSlug = cleanSlug(watchedSlug);

  type SavedState = { slug: string; status: string; data: unknown; seo: unknown; publishAt: string | null; unpublishAt: string | null };
  const saved = useRef<{ payload: SavedState; snapshot: string } | null>(null);
  const [, setSavedVersion] = useState(0);
  const markSaved = (payload: SavedState) => {
    saved.current = { payload, snapshot: entrySnapshot(payload) };
    setSavedVersion((v) => v + 1);
  };
  /** What Update would send now, in the shape `markSaved` stores. */
  const currentState = (): SavedState => {
    const { slug, ...rest } = getValues();
    const seo = {
      title: seoTitle.trim() || undefined,
      description: seoDescription.trim() || undefined,
      image: seoImage.trim() || undefined,
      noIndex: seoNoIndex || undefined,
    };
    return {
      slug: cleanSlug(slug || ''),
      status,
      data: rest,
      seo: Object.values(seo).some((v) => v !== undefined) ? seo : null,
      publishAt: status === 'draft' && publishAt ? new Date(publishAt).toISOString() : null,
      unpublishAt: status !== 'archived' && unpublishAt ? new Date(unpublishAt).toISOString() : null,
    };
  };
  const isDirty = () => !!entry && !!saved.current && entrySnapshot(currentState()) !== saved.current.snapshot;
  const dirty = !loading && isDirty();
  /** Saves as Update does; true when nothing is left unsaved. */
  const saveNow = async () => {
    await handleSubmit(onSubmit)();
    return !isDirty();
  };
  const { guard, leaveDialog } = useLeaveGuard(dirty, () => saveNow());

  useEffect(() => {
    api.get(`/entries/${id}`)
      .then(async (res) => {
        const e: Entry = res.data;
        setEntry(e);
        setStatus(e.status ?? 'published');
        const entryLocale = e.locale ?? defaultLocale;
        setLocale(entryLocale);
        const transList: TranslationItem[] = e.translations ?? [];
        setTranslations(transList);
        // Reference language: the default language when editing a translation,
        // otherwise the first other translation (or another enabled language).
        const cfg = await loadLocales();
        const defaultRef = entryLocale === cfg.defaultLocale
          ? (transList.find((t) => t.locale !== entryLocale)?.locale || cfg.locales.find((l) => l !== entryLocale) || entryLocale)
          : cfg.defaultLocale;
        setBaseLocale(defaultRef);
        setSeoTitle(e.seo?.title ?? '');
        setSeoDescription(e.seo?.description ?? '');
        setSeoImage(e.seo?.image ?? '');
        setSeoNoIndex(e.seo?.noIndex ?? false);
        setPublishAt(toLocalDatetimeString(e.publishAt));
        setUnpublishAt(toLocalDatetimeString(e.unpublishAt));
        const ctRes = await api.get(`/content-types/${e.contentTypeId}`);
        setContentType(ctRes.data);
        // Arriving from "Save draft & preview" on the new-entry page.
        if (ctRes.data?.previewUrl && new URLSearchParams(window.location.search).get('live') === '1') setSidePanel('live');
        reset({ slug: e.slug, ...e.data });
        const loadedPublishAt = toLocalDatetimeString(e.publishAt);
        markSaved({
          slug: e.slug,
          status: e.status ?? 'published',
          data: e.data,
          seo: e.seo ?? null,
          publishAt: e.status === 'draft' && loadedPublishAt ? new Date(loadedPublishAt).toISOString() : null,
          unpublishAt: e.status !== 'archived' && e.unpublishAt ? new Date(toLocalDatetimeString(e.unpublishAt)).toISOString() : null,
        });
      })
      .catch(() => { toast.error(t('toast.loadEntryFailed')); router.push('/pages'); })
      .finally(() => setLoading(false));
  }, [id]);

  const onSubmit = async (values: Record<string, any>) => {
    if (!entry) return;
    setSubmitting(true);
    try {
      const { slug, ...rest } = values;
      const cleanFinalSlug = cleanSlug(slug || '');

      const seo = {
        title: seoTitle.trim() || undefined,
        description: seoDescription.trim() || undefined,
        image: seoImage.trim() || undefined,
        noIndex: seoNoIndex || undefined,
      };
      const hasSeo = Object.values(seo).some((v) => v !== undefined);

      const publishAtIso = status === 'draft' && publishAt ? new Date(publishAt).toISOString() : null;
      const unpublishAtIso = status !== 'archived' && unpublishAt ? new Date(unpublishAt).toISOString() : null;
      const res = await api.put(`/entries/${entry.id}`, {
        slug: cleanFinalSlug,
        status,
        data: pruneEntryData(rest, contentType?.schema ?? []),
        seo: hasSeo ? seo : null,
        publishAt: publishAtIso,
        unpublishAt: unpublishAtIso,
      });
      // Stay on the page. The form keeps its values, so nothing remounts and the scroll position
      // holds; what was sent becomes the saved state, so "Unsaved changes" clears.
      setEntry((e) => e ? { ...e, ...res.data } : e);
      setValue('slug', cleanFinalSlug);
      markSaved({
        slug: cleanFinalSlug,
        status,
        data: rest,
        seo: hasSeo ? seo : null,
        publishAt: publishAtIso,
        unpublishAt: unpublishAtIso,
      });
      setTranslations((list) => list.map((item) => item.id === entry.id ? { ...item, status } : item));
      if (versionsOpen) void loadVersions();
      toast.success(t('toast.updated'));
    } catch (err: any) {
      toast.error(apiErrorMessage(err, tc('somethingWentWrong'), contentType?.schema, values));
    } finally {
      setSubmitting(false);
    }
  };

  // Publishing (and approving reviews) is the content type's "Can publish" permission
  const canApprove = access.canContent('publish', contentType?.name);
  const canUpdate = access.canContent('update', contentType?.name);
  const [releaseOpen, setReleaseOpen] = useState(false);

  const handleApprove = async () => {
    if (!entry) return;
    setSubmitting(true);
    try {
      await api.put(`/entries/${entry.id}`, { status: 'published' });
      setStatus('published');
      setEntry((e) => e ? { ...e, status: 'published' } : e);
      if (saved.current) markSaved({ ...saved.current.payload, status: 'published' });
      toast.success(t('toast.approved'));
    } catch (err: any) {
      toast.error(apiErrorMessage(err, t('toast.approveFailed')));
    } finally {
      setSubmitting(false);
    }
  };

  // "Return to Draft" asks for an optional note first (saved as a change request)
  const [sendBackOpen, setSendBackOpen] = useState(false);
  const handleReturnToDraft = async (note: string) => {
    if (!entry) return;
    setSubmitting(true);
    try {
      if (note) await api.post(`/entries/${entry.id}/notes`, { body: note, kind: 'changes' });
      await api.put(`/entries/${entry.id}`, { status: 'draft' });
      setStatus('draft');
      setEntry((e) => e ? { ...e, status: 'draft' } : e);
      if (saved.current) markSaved({ ...saved.current.payload, status: 'draft' });
      toast.success(t('toast.returnedToDraft'));
    } catch (err: any) {
      toast.error(apiErrorMessage(err, t('toast.returnToDraftFailed')));
    } finally {
      setSubmitting(false);
    }
  };

  const loadVersions = async () => {
    if (!entry) return;
    setVersionsLoading(true);
    try {
      const res = await api.get(`/entries/${entry.id}/versions`);
      setVersions(res.data ?? []);
    } catch {
      toast.error(t('versions.loadFailed'));
    } finally {
      setVersionsLoading(false);
    }
  };

  const handleRestoreVersion = async (versionId: number) => {
    if (!entry) return;
    setRestoringVersion(versionId);
    try {
      const res = await api.post(`/entries/${entry.id}/versions/${versionId}/restore`);
      const restored = res.data;
      setEntry(restored);
      setStatus(restored.status ?? 'published');
      reset({ slug: restored.slug, ...restored.data });
      markSaved({ ...currentState(), status: restored.status ?? 'published' });
      toast.success(t('versions.restored'));
      await loadVersions();
    } catch (err: any) {
      toast.error(apiErrorMessage(err, t('versions.restoreFailed')));
    } finally {
      setRestoringVersion(null);
    }
  };

  // Language tabs: every enabled language plus any language this page already has.
  const languageTabs = (() => {
    const own = { id: entry?.id, locale };
    const list = translations.length > 0 ? translations : (entry ? [{ id: entry.id, locale, status, updatedAt: '' }] : []);
    const codes = [...SUPPORTED_LOCALES.map((l) => l.code), ...list.map((tr) => tr.locale)].filter((c, i, all) => all.indexOf(c) === i);
    return codes.map((code) => {
      const tr = code === own.locale ? { id: own.id, status } : list.find((x) => x.locale === code);
      return { code, label: SUPPORTED_LOCALES.find((l) => l.code === code)?.label || localeLabel(code), id: tr?.id, status: tr?.status };
    });
  })();
  const canCreateTranslation = access.canContent('create', contentType?.name);

  // Copy the saved page into a new draft (unsaved edits go through the leave dialog first).
  const [duplicating, setDuplicating] = useState(false);
  const handleDuplicate = async () => {
    if (!entry) return;
    setDuplicating(true);
    try {
      const res = await api.post(`/entries/${entry.id}/duplicate`);
      toast.success(t('toast.duplicated', { slug: res.data.slug }));
      router.push(`/pages/${res.data.id}/edit`);
    } catch (err: any) {
      toast.error(apiErrorMessage(err, t('toast.duplicateFailed')));
    } finally {
      setDuplicating(false);
    }
  };
  // The languages this page exists in: they all share the slug
  const sharedSlugLanguages = languageTabs.filter((tab) => tab.id).map((tab) => tab.label);

  /** Save what's typed (as Update does), then open or create the other language. */
  const switchLanguage = async (code: string, targetId?: number) => {
    // The save failed or a field is invalid: stay, so nothing is lost.
    if (isDirty() && !(await saveNow())) return;
    if (targetId) router.push(`/pages/${targetId}/edit`);
    else await handleAddTranslation(code);
  };

  const handleAddTranslation = async (targetLocale: string) => {
    if (!entry) return;
    setCreatingTranslation(true);
    try {
      const res = await api.post(`/entries/${entry.id}/translate`, {
        targetLocale,
        copyData: true,
      });
      toast.success(t('translations.created', { locale: targetLocale.toUpperCase() }));
      router.push(`/pages/${res.data.id}/edit`);
    } catch (err: any) {
      toast.error(apiErrorMessage(err, t('translations.createFailed')));
    } finally {
      setCreatingTranslation(false);
    }
  };

  const fetchBaseLocale = async (loc: string, currentEntry?: Entry | null) => {
    const active = currentEntry ?? entry;
    if (!active) return;
    setLoadingBase(true);
    try {
      const transList = active.translations || translations;
      const sibling = transList.find((t) => t.locale === loc && t.id !== active.id);
      if (sibling) {
        const res = await api.get(`/entries/${sibling.id}`);
        setBaseEntry(res.data);
      } else {
        const res = await api.get('/entries', {
          params: { contentTypeId: active.contentTypeId, slug: active.slug, locale: loc, limit: 1 },
        });
        const items = res.data.data ?? res.data;
        const found = Array.isArray(items) ? items[0] : null;
        setBaseEntry(found || null);
      }
    } catch {
      setBaseEntry(null);
    } finally {
      setLoadingBase(false);
    }
  };

  useEffect(() => {
    if (sidePanel === 'reference' && entry) {
      fetchBaseLocale(baseLocale, entry);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sidePanel, baseLocale, entry?.id]);

  const copyFieldsFromBase = () => {
    if (!baseEntry?.data) return;
    const currentVals = getValues();
    const updated = { ...currentVals };
    let copiedCount = 0;
    for (const [k, v] of Object.entries(baseEntry.data)) {
      if (updated[k] === undefined || updated[k] === null || updated[k] === '') {
        updated[k] = v;
        copiedCount++;
      }
    }
    reset(updated);
    toast.success(t('reference.copied', { count: copiedCount, locale: baseLocale.toUpperCase() }));
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-32" />
        <Card><CardContent className="space-y-4 pt-4">
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-9 w-full" />
        </CardContent></Card>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Top breadcrumbs and active user presence */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <Button variant="ghost" size="sm" className="gap-1.5 text-muted-foreground" onClick={() => guard(() => router.push(contentType ? `/pages?ct=${contentType.name}` : '/pages'))}>
          <ArrowLeft className="h-4 w-4" /> {t('header.backTo', { name: contentType ? ctLabel(contentType) : t('header.entries') })}
        </Button>

        <div className="flex flex-wrap items-center gap-2">
          {/* Active Presence Avatars */}
          {activeUsers.length > 0 && (
            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-border bg-card text-xs">
              <span className="relative flex h-2 w-2 mr-0.5">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
              </span>
              <span className="text-[11px] text-muted-foreground font-medium mr-1">
                {t('presence.online', { count: activeUsers.length })}
              </span>
              <div className="flex -space-x-1.5 overflow-hidden">
                {activeUsers.slice(0, 4).map((u) => (
                  <div
                    key={u.id || u.email}
                    title={`${u.email} (${u.role})`}
                    className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-indigo-600 text-[10px] font-bold text-white ring-2 ring-background uppercase"
                  >
                    {u.email.charAt(0)}
                  </div>
                ))}
              </div>
            </div>
          )}

          {entry && canCreateTranslation && (
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5 h-8 text-xs"
              disabled={duplicating}
              onClick={() => guard(handleDuplicate)}
              title={t('header.duplicateTitle')}
              data-testid="duplicate-entry"
            >
              {duplicating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CopyPlus className="h-3.5 w-3.5 text-sky-500" />}
              {t('header.duplicate')}
            </Button>
          )}
          {contentType && access.canEdit('content_model') && (
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5 h-8 text-xs"
              onClick={() => guard(() => router.push(`/content-types/${contentType.id}/edit`))}
              title={t('header.editSchemaTitle')}
            >
              <Settings className="h-3.5 w-3.5 text-indigo-400" />
              {t('header.editSchema')}
            </Button>
          )}
          {contentType && me?.role === 'admin' && (
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5 h-8 text-xs"
              onClick={() => guard(() => router.push(`/users/permissions?tab=fields&ct=${contentType.name}`))}
              title={t('header.fieldPermissionsTitle')}
            >
              <Shield className="h-3.5 w-3.5 text-amber-400" />
              {t('header.fieldPermissions')}
            </Button>
          )}
        </div>
      </div>

      {/* Real-time Conflict Soft-Lock Banner */}
      {isLockedByOther && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-amber-200">
          <div className="flex items-center gap-2.5 text-sm">
            <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" />
            <span>
              {t.rich('presence.lockedBy', { email: lock?.email ?? '', b: (chunks) => <strong>{chunks}</strong> })}
            </span>
          </div>
          {canApprove && (
            <Button
              size="sm"
              variant="outline"
              className="h-7 text-xs gap-1.5 border-amber-500/50 bg-amber-500/20 text-amber-300 hover:bg-amber-500/30 shrink-0"
              onClick={takeoverLock}
            >
              <Lock className="h-3 w-3" />
              {t('presence.takeOver')}
            </Button>
          )}
        </div>
      )}

      {/* Pending review approval banner — shown to admins and editors only */}
      {status === 'pending_review' && canApprove && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 dark:border-blue-800 dark:bg-blue-950/40">
          <div className="flex items-center gap-2 text-sm text-blue-700 dark:text-blue-300">
            <ThumbsUp className="h-4 w-4 shrink-0" />
            <span>{t('review.banner')}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button size="sm" variant="outline" disabled={submitting} onClick={() => setSendBackOpen(true)}>
              <Undo2 className="h-3.5 w-3.5 mr-1.5" />
              {t('review.returnToDraft')}
            </Button>
            <Button size="sm" disabled={submitting} onClick={handleApprove}>
              <ThumbsUp className="h-3.5 w-3.5 mr-1.5" />
              {t('review.approve')}
            </Button>
          </div>
          <SendBackDialog slug={entry?.slug ?? ''} open={sendBackOpen} onOpenChange={setSendBackOpen} onConfirm={(note) => void handleReturnToDraft(note)} />
        </div>
      )}

      {leaveDialog}

      <Card>
        {/* Sticks below the top bar (h-14) from lg up; on small screens its controls wrap too tall to keep in view.
            The negative margins take over the card's top padding and gap, so nothing shows above or below it. */}
        <div ref={stickyHeaderRef} className={STICKY_HEADER}>
        <CardHeader>
          <div className="flex items-start justify-between gap-4 flex-wrap">
            <div>
              <CardTitle>{contentType ? t('edit.titleWithType', { type: ctLabel(contentType) }) : t('edit.title')}</CardTitle>
              <CardDescription>{t('edit.description')}</CardDescription>
            </div>
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              {dirty && (
                <span data-testid="unsaved-changes" className="flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-400 mr-1">
                  <span className="h-2 w-2 rounded-full bg-amber-500" aria-hidden />
                  {t('edit.unsaved')}
                </span>
              )}

              {/* Status Selector */}
              <Select value={status} onValueChange={(v) => { if (v) setStatus(v); }}>
                <SelectTrigger className="h-8 w-auto min-w-36 text-xs font-medium border-border/80 bg-background/80">
                  <div className="flex items-center gap-2 truncate">
                    {/* The selected item's label (colour dot + name) shows here. */}
                    <SelectValue />
                  </div>
                </SelectTrigger>
                <SelectContent align="end">
                  <SelectItem value="draft">
                    <div className="flex items-center gap-2">
                      <span className="h-2 w-2 rounded-full bg-amber-500" />
                      <span>{tc('statuses.draft')}</span>
                    </div>
                  </SelectItem>
                  <SelectItem value="pending_review">
                    <div className="flex items-center gap-2">
                      <span className="h-2 w-2 rounded-full bg-blue-500" />
                      <span>{tc('statuses.pending_review')}</span>
                    </div>
                  </SelectItem>
                  <SelectItem value="staging">
                    <div className="flex items-center gap-2">
                      <span className="h-2 w-2 rounded-full bg-purple-500" />
                      <span>{tc('statuses.staging')}</span>
                    </div>
                  </SelectItem>
                  <SelectItem value="published">
                    <div className="flex items-center gap-2">
                      <span className="h-2 w-2 rounded-full bg-emerald-500" />
                      <span>{tc('statuses.published')}</span>
                    </div>
                  </SelectItem>
                  <SelectItem value="archived">
                    <div className="flex items-center gap-2">
                      <span className="h-2 w-2 rounded-full bg-zinc-500" />
                      <span>{tc('statuses.archived')}</span>
                    </div>
                  </SelectItem>
                </SelectContent>
              </Select>

              {canApprove && access.canEdit('releases') && (
                <Button type="button" variant="outline" size="sm" className="h-8 text-xs gap-1.5" onClick={() => setReleaseOpen(true)} title={t('edit.releaseTitle')}>
                  <Package className="h-3.5 w-3.5" />
                  {t('edit.release')}
                </Button>
              )}
              <AddToReleaseDialog entryIds={[Number(id)]} open={releaseOpen} onOpenChange={setReleaseOpen} />
              {canUpdate && <ShareEntryDialog entryId={Number(id)} />}

              {/* Top Quick Save / Update Button */}
              <Button data-save-shortcut type="submit" form="entry-form" size="sm" className="h-8 text-xs font-medium gap-1.5" disabled={submitting}>
                {submitting ? tc('saving') : status === 'published' ? t('edit.update') : tc('save')}
              </Button>

              {/* Segmented Side Panel Toggle: JSON vs Reference */}
              <div className="inline-flex items-center rounded-md border border-border/80 p-0.5 bg-muted/40 shadow-xs">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className={cn(
                    "h-7 px-2.5 text-xs gap-1.5 transition-all font-medium",
                    sidePanel === 'json'
                      ? "bg-background text-foreground shadow-xs border border-border/60"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                  onClick={() => setSidePanel((p) => (p === 'json' ? 'none' : 'json'))}
                  title={t('json.toggle')}
                >
                  <Braces className="h-3.5 w-3.5" />
                  JSON
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className={cn(
                    "h-7 px-2.5 text-xs gap-1.5 transition-all font-medium",
                    sidePanel === 'reference'
                      ? "bg-background text-blue-500 shadow-xs border border-border/60"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                  onClick={() => setSidePanel((p) => (p === 'reference' ? 'none' : 'reference'))}
                  title={t('reference.toggleTitle')}
                >
                  <Languages className="h-3.5 w-3.5" />
                  {t('reference.toggle')}
                </Button>
                {contentType?.previewUrl && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className={cn(
                      "h-7 px-2.5 text-xs gap-1.5 transition-all font-medium",
                      sidePanel === 'live'
                        ? "bg-background text-emerald-500 shadow-xs border border-border/60"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                    onClick={() => setSidePanel((p) => (p === 'live' ? 'none' : 'live'))}
                    title={tp('toggleTitle')}
                    aria-pressed={sidePanel === 'live'}
                  >
                    <MonitorPlay className="h-3.5 w-3.5" />
                    {tp('toggle')}
                  </Button>
                )}
              </div>
            </div>
          </div>
          {languageTabs.length > 1 && (
            // One tab per language of this page: open one, or add a missing one (a draft copy of this entry).
            <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                <Languages className="h-3.5 w-3.5" aria-hidden="true" />
                {t('translations.tabsLabel')}
              </span>
            <div role="tablist" aria-label={t('translations.tabsLabel')} className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-border/80 bg-muted/40 p-1">
              {languageTabs.map((tab) => {
                const current = tab.id === entry?.id;
                const tabStatus = current ? status : tab.status;
                const statusText = tabStatus ? (tc.has(`statuses.${tabStatus}`) ? tc(`statuses.${tabStatus}`) : tabStatus) : '';
                if (!tab.id) {
                  return (
                    <button
                      key={tab.code}
                      type="button"
                      role="tab"
                      aria-selected={false}
                      disabled={creatingTranslation || !canCreateTranslation}
                      title={t('translations.addTitle', { language: tab.label })}
                      onClick={() => switchLanguage(tab.code)}
                      className="inline-flex items-center gap-1 rounded-md border border-dashed border-border px-3 py-1.5 text-sm text-muted-foreground transition-colors hover:border-primary hover:text-foreground disabled:pointer-events-none disabled:opacity-50"
                    >
                      <Plus className="h-3 w-3" />
                      {tab.label}
                    </button>
                  );
                }
                return (
                  <button
                    key={tab.code}
                    type="button"
                    role="tab"
                    aria-selected={current}
                    title={t('translations.tabTitle', { language: tab.label, status: statusText })}
                    onClick={() => { if (!current) switchLanguage(tab.code, tab.id); }}
                    className={cn(
                      'inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-sm transition-colors',
                      current
                        ? 'bg-background font-semibold text-foreground shadow-xs ring-1 ring-border'
                        : 'font-medium text-muted-foreground hover:bg-background/60 hover:text-foreground',
                    )}
                  >
                    <span className={cn('h-2 w-2 shrink-0 rounded-full', STATUS_DOT[tabStatus ?? ''] ?? 'bg-muted-foreground/50')} aria-hidden="true" />
                    {tab.label}
                    <span className="font-mono text-[10px] uppercase text-muted-foreground">{tab.code}</span>
                  </button>
                );
              })}
            </div>
            </div>
          )}
        </CardHeader>
        </div>

        {/* Columns stretch to the form's height, so the side pane has room to stay in view (sticky). */}
        <div
          ref={containerRef}
          className={STICKY_PANE_ROW}
          style={paneRowStyle}
        >
          {/* Left pane: form */}
          <div style={paneWidth(sidePanel !== 'none' ? leftPct : 100)} className={MAIN_PANE}>
          <form id="entry-form" onSubmit={handleSubmit(onSubmit)} className="space-y-4">

            {/* Review notes first: an open change request is the first thing a writer sees */}
            {entry && (
              <EntryReviewNotes
                entryId={entry.id}
                status={status}
                canReview={canUpdate || canApprove}
                onSentBack={() => {
                  setStatus('draft');
                  setTranslations((list) => list.map((item) => item.id === entry.id ? { ...item, status: 'draft' } : item));
                }}
              />
            )}

            {/* Slug (editable — changing it breaks existing links/SEO) */}
            <div className="space-y-1.5 mb-4.5">
              <Label htmlFor="slug" className="text-xs font-semibold text-foreground/90 block">{t('slug.label')}</Label>
              {(() => {
                const slugReg = register('slug', {
                  validate: (v) => {
                    const cleaned = cleanSlug(v || '');
                    if (!cleaned) return t('slug.required');
                    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(cleaned)) {
                      return t('slug.invalid');
                    }
                    return true;
                  },
                });
                return (
                  <Input
                    id="slug"
                    {...slugReg}
                    onChange={(e) => {
                      const target = e.target;
                      const start = target.selectionStart;
                      const end = target.selectionEnd;
                      const oldVal = target.value;
                      const formatted = formatSlugInput(oldVal);
                      target.value = formatted;
                      if (start !== null && end !== null && formatted.length === oldVal.length) {
                        target.setSelectionRange(start, end);
                      }
                      slugReg.onChange(e);
                    }}
                    onBlur={(e) => {
                      const cleaned = cleanSlug(e.target.value);
                      if (e.target.value !== cleaned) {
                        e.target.value = cleaned;
                        setValue('slug', cleaned, { shouldValidate: true });
                      }
                      slugReg.onBlur(e);
                    }}
                    className={cn(errors.slug && 'border-destructive focus-visible:ring-destructive')}
                  />
                );
              })()}
              <div className="flex items-center gap-2 text-xs bg-muted/30 px-3 py-1.5 rounded-md border border-border/50 font-mono mt-1.5 text-muted-foreground">
                <span className="text-[11px] font-sans font-medium text-muted-foreground/70 select-none shrink-0">
                  {t('slug.previewUrl')}
                </span>
                <span className="truncate text-foreground font-medium">
                  /api/<span className="text-muted-foreground">{contentType ? contentType.name.replace(/_/g, '-') : 'content-type'}</span>/<span className="text-primary font-semibold">{previewSlug || '…'}</span>
                </span>
              </div>
              {errors.slug ? (
                <p className="mt-1 text-xs text-destructive">{errors.slug.message as string}</p>
              ) : (
                <>
                  {sharedSlugLanguages.length > 1 && (
                    <p className="text-[11px] text-muted-foreground">
                      {t('slug.sharedByLanguages', { languages: sharedSlugLanguages.join(', ') })}
                    </p>
                  )}
                  <p className="text-[11px] text-amber-500">{t('slug.changeWarning')}</p>
                </>
              )}
            </div>

            {/* Scheduled publish */}
            {status === 'draft' && (
              <div className="mb-4 p-3.5 rounded-xl border border-border/80 bg-muted/20 backdrop-blur-xs">
                <div className="flex items-center justify-between mb-2">
                  <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                    <Clock className="h-3.5 w-3.5 text-primary" />
                    {t('schedule.title')}
                  </Label>
                  {publishAt && (
                    <span className="text-[11px] px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-500 font-medium">
                      {t('schedule.active')}
                    </span>
                  )}
                </div>
                <DateTimePicker
                  value={publishAt}
                  onChange={setPublishAt}
                  placeholder={t('schedule.placeholder')}
                />
                <p className="mt-2 text-xs text-muted-foreground">
                  {publishAt ? (
                    <span className="text-foreground/90 font-medium">
                      {t.rich('schedule.willPublish', {
                        date: new Date(publishAt).toLocaleDateString(undefined, {
                          month: 'short',
                          day: 'numeric',
                          year: 'numeric',
                        }),
                        time: new Date(publishAt).toLocaleTimeString(undefined, {
                          hour: '2-digit',
                          minute: '2-digit',
                        }),
                        b: (chunks) => <span className="text-primary font-semibold">{chunks}</span>,
                      })}
                    </span>
                  ) : (
                    t('schedule.help')
                  )}
                </p>
              </div>
            )}

            {/* Scheduled unpublish: takes a live entry off the site (back to Draft) */}
            {status !== 'archived' && (
              <div className="mb-4 p-3.5 rounded-xl border border-border/80 bg-muted/20 backdrop-blur-xs">
                <div className="flex items-center justify-between mb-2">
                  <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                    <CalendarOff className="h-3.5 w-3.5 text-primary" />
                    {t('unpublish.title')}
                  </Label>
                  {unpublishAt && (
                    <span className="text-[11px] px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400 font-medium">
                      {t('schedule.active')}
                    </span>
                  )}
                </div>
                <DateTimePicker
                  value={unpublishAt}
                  onChange={setUnpublishAt}
                  placeholder={t('unpublish.placeholder')}
                />
                <p className="mt-2 text-xs text-muted-foreground">
                  {unpublishAt ? (
                    <span className="text-foreground/90 font-medium">
                      {t.rich('unpublish.willUnpublish', {
                        date: new Date(unpublishAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }),
                        time: new Date(unpublishAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }),
                        b: (chunks) => <span className="text-primary font-semibold">{chunks}</span>,
                      })}
                    </span>
                  ) : (
                    t('unpublish.help')
                  )}
                </p>
                {unpublishAt && status === 'draft' && publishAt && new Date(unpublishAt) <= new Date(publishAt) && (
                  <p className="mt-1 text-xs text-destructive">{t('unpublish.beforePublish')}</p>
                )}
              </div>
            )}

            {contentType && contentType.schema.length > 0 && (
              <div className="pt-6">
                <div className="flex items-center justify-between pb-2 mb-1">
                  <div className="flex items-center gap-2">
                    <span className="text-base font-semibold text-foreground">{t('form.fields')}</span>
                    {contentType.displayName && (
                      <span className="text-xs text-muted-foreground font-normal">
                        ({contentType.displayName})
                      </span>
                    )}
                    {languageTabs.length > 1 && (
                      // Which language these fields belong to, right where you type
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/40 bg-primary/10 px-2.5 py-0.5 text-[11px] font-medium text-foreground">
                        <Languages className="h-3 w-3" aria-hidden="true" />
                        {t('translations.editing', { language: SUPPORTED_LOCALES.find((l) => l.code === locale)?.label || localeLabel(locale) })}
                        <span className="font-mono uppercase text-muted-foreground">{locale}</span>
                      </span>
                    )}
                  </div>
                  <span className="text-xs text-muted-foreground">
                    {t('form.fieldCount', { count: contentType.schema.length })}
                  </span>
                </div>
                <Separator className="mt-1 mb-5 bg-border/70" />

                <div className="mb-4">
                  <AiDraftButton
                    contentTypeId={contentType.id}
                    current={() => getValues()}
                    onDraft={(data) => Object.entries(data).forEach(([k, v]) => setValue(k, v, { shouldDirty: true }))}
                  />
                </div>
                <div>
                  <SchemaFormFields
                    schema={contentType.schema}
                    renderField={(field, bare) => withCondition(field as any, { control, fields: contentType.schema as any, path: '' }, (
                      // data-np-field: the live preview's click-to-edit finds the field by it.
                      <div key={field.name} data-np-field={field.name}>
                        <DynamicFormField field={field} control={control} register={register} errors={errors} watch={watch} entryId={Number(id)} bare={bare} />
                      </div>
                    ))}
                  />
                </div>
              </div>
            )}

            {/* SEO Panel */}
            <div className="mt-6">
              <div className="pt-3 pb-2 mb-1">
                <span className="text-base font-semibold text-foreground">{t('seo.heading')}</span>
                <Separator className="mt-2 bg-foreground/15" />
              </div>
              <button
                type="button"
                onClick={() => setSeoOpen((v) => !v)}
                className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors w-full text-left px-1 py-1.5"
              >
                <Search className="h-3.5 w-3.5" />
                <span>{t('seo.toggle')}</span>
                {(seoTitle || seoDescription || seoImage || seoNoIndex) && (
                  <span className="ml-auto text-[10px] bg-blue-500/15 text-blue-400 rounded px-1.5 py-0.5">{t('seo.customized')}</span>
                )}
                <ChevronRight className={cn('h-3.5 w-3.5 ml-auto transition-transform duration-200', seoOpen && 'rotate-90')} />
              </button>

              <FoldPanel open={seoOpen} lazy>
                <div className="rounded-md border border-border bg-muted/20 p-4 space-y-3 mt-1">
                  <div className="space-y-1.5">
                    <Label htmlFor="seo-title" className="text-xs">{t('seo.title')}</Label>
                    <Input
                      id="seo-title"
                      placeholder={t('seo.titlePlaceholder')}
                      value={seoTitle}
                      onChange={(e) => setSeoTitle(e.target.value)}
                      maxLength={70}
                    />
                    <p className="text-[10px] text-muted-foreground">{t('seo.charCount', { count: seoTitle.length, max: 70 })}</p>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="seo-desc" className="text-xs">{t('seo.description')}</Label>
                    <textarea
                      id="seo-desc"
                      placeholder={t('seo.descriptionPlaceholder')}
                      value={seoDescription}
                      onChange={(e) => setSeoDescription(e.target.value)}
                      maxLength={160}
                      rows={2}
                      className="flex w-full rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring resize-none"
                    />
                    <p className="text-[10px] text-muted-foreground">{t('seo.charCount', { count: seoDescription.length, max: 160 })}</p>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="seo-image" className="text-xs">{t('seo.image')}</Label>
                    <Input
                      id="seo-image"
                      placeholder={t('seo.imagePlaceholder')}
                      value={seoImage}
                      onChange={(e) => setSeoImage(e.target.value)}
                    />
                  </div>

                  <label className="flex items-center gap-2.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={seoNoIndex}
                      onChange={(e) => setSeoNoIndex(e.target.checked)}
                      className="h-4 w-4 rounded border border-input"
                    />
                    <span className="text-xs text-foreground">{t('seo.noIndex')}</span>
                  </label>
                </div>
              </FoldPanel>
            </div>
          </form>
          </div>

          {/* Drag handle */}
          {sidePanel !== 'none' && (
            <div
              onMouseDown={onDragStart}
              className="relative hidden w-px self-stretch shrink-0 cursor-col-resize lg:block group select-none bg-border hover:bg-primary/40 transition-colors"
            >
              <div className="absolute inset-y-0 -left-2 -right-2" />
            </div>
          )}

          {/* Right pane: Translation Workspace or JSON Preview */}
          {sidePanel !== 'none' && (() => {
            if (sidePanel === 'live' && contentType?.previewUrl) {
              const { slug: liveSlug, ...liveData } = watchedValues;
              return (
                <div style={paneWidth(100 - leftPct)} className={SIDE_PANE}>
                  <LivePreviewPane
                    template={contentType.previewUrl}
                    contentType={contentType.name}
                    entryId={entry?.id}
                    slug={entry?.slug ?? ''}
                    liveSlug={cleanSlug(liveSlug || '')}
                    locale={locale}
                    data={liveData}
                    onFocusField={focusField}
                    onClose={() => setSidePanel('none')}
                  />
                </div>
              );
            }
            if (sidePanel === 'reference') {
              return (
                <div style={paneWidth(100 - leftPct)} className={`${SIDE_PANE} bg-muted/10`}>
                  <div className={`${SIDE_PANE_BODY} overflow-y-auto px-4 py-4 space-y-3`}>
                    <div className="flex items-center justify-between gap-2 border-b border-border pb-3">
                      <div className="flex items-center gap-1.5">
                        <Languages className="h-4 w-4 text-blue-400" />
                        <span className="text-xs font-semibold">{t('reference.title')}</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Select
                          value={baseLocale}
                          onValueChange={(val) => {
                            if (val) {
                              setBaseLocale(val);
                              fetchBaseLocale(val);
                            }
                          }}
                        >
                          <SelectTrigger className="h-7 w-32 text-xs">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent align="end">
                            {SUPPORTED_LOCALES.map((l) => {
                              const exists = translations.some((t) => t.locale === l.code);
                              return (
                                <SelectItem key={l.code} value={l.code}>
                                  <div className="flex items-center gap-1.5">
                                    <span>{l.code.toUpperCase()}</span>
                                    {exists && (
                                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 ml-1 shrink-0" title={t('reference.available')} />
                                    )}
                                  </div>
                                </SelectItem>
                              );
                            })}
                          </SelectContent>
                        </Select>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-muted-foreground hover:text-foreground"
                          onClick={() => setSidePanel('none')}
                          title={t('reference.close')}
                          aria-label={t('reference.close')}
                        >
                          <X className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>

                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="w-full h-7 text-xs gap-1.5 border-blue-500/30 text-blue-400 hover:bg-blue-500/10"
                      onClick={copyFieldsFromBase}
                      disabled={loadingBase || !baseEntry}
                    >
                      <CopyCheck className="h-3.5 w-3.5" />
                      {t('reference.copyEmpty', { locale: baseLocale.toUpperCase() })}
                    </Button>

                    {loadingBase ? (
                      <div className="py-8 flex items-center justify-center text-muted-foreground text-xs gap-2">
                        <Loader2 className="h-4 w-4 animate-spin text-blue-400" />
                        {t('reference.loading', { locale: baseLocale.toUpperCase() })}
                      </div>
                    ) : !baseEntry ? (
                      <div className="py-8 text-center text-xs text-muted-foreground px-4 space-y-2 border border-dashed rounded-md">
                        <p>{t.rich('reference.none', { locale: baseLocale.toUpperCase(), b: (chunks) => <strong>{chunks}</strong> })}</p>
                        <p className="text-[11px] opacity-75">
                          {t('reference.noneHint')}
                        </p>
                      </div>
                    ) : !contentType?.schema ? (
                      <p className="text-xs text-muted-foreground">{t('reference.noFields')}</p>
                    ) : (
                      <div className="space-y-3 max-h-[70vh] overflow-y-auto pr-1">
                        <div className="rounded-md border border-border bg-card p-2.5">
                          <div className="flex items-center justify-between text-[11px] text-muted-foreground mb-1">
                            <span className="font-semibold uppercase">{t('slug.label')}</span>
                            <span className="font-mono text-[10px]">core</span>
                          </div>
                          <p className="text-xs font-mono bg-muted/40 p-1.5 rounded text-foreground break-all">
                            {baseEntry?.slug || '—'}
                          </p>
                        </div>

                        {contentType.schema.map((field) => {
                          const val = baseEntry?.data?.[field.name];
                          const displayVal = typeof val === 'object' ? JSON.stringify(val, null, 2) : String(val ?? '—');
                          return (
                            <div key={field.name} className="rounded-md border border-border bg-card p-2.5">
                              <div className="flex items-center justify-between text-[11px] text-muted-foreground mb-1">
                                <span className="font-semibold">{field.label || field.name}</span>
                                <Badge variant="outline" className="text-[9px] font-mono px-1 py-0 uppercase">
                                  {field.type}
                                </Badge>
                              </div>
                              <div className="text-xs text-foreground bg-muted/40 p-2 rounded max-h-36 overflow-y-auto whitespace-pre-wrap leading-relaxed font-sans">
                                {displayVal}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              );
            }

            const { slug, ...fieldData } = watchedValues;
            const seo = {
              title: seoTitle.trim() || undefined,
              description: seoDescription.trim() || undefined,
              image: seoImage.trim() || undefined,
              noIndex: seoNoIndex || undefined,
            };
            const hasSeo = Object.values(seo).some((v) => v !== undefined);
            const liveJson = {
              id: entry?.id,
              slug: slug ?? entry?.slug,
              status,
              locale,
              contentTypeId: entry?.contentTypeId,
              data: pruneEntryData(fieldData, contentType?.schema ?? []),
              seo: hasSeo ? seo : null,
              publishAt: status === 'draft' && publishAt ? new Date(publishAt).toISOString() : null,
              unpublishAt: status !== 'archived' && unpublishAt ? new Date(unpublishAt).toISOString() : null,
            };
            const jsonStr = JSON.stringify(liveJson, null, 2);
            return (
              <div style={paneWidth(100 - leftPct)} className={SIDE_PANE}>
                {/* Stays in view just below the sticky top bar (h-14); the JSON scrolls inside. */}
                <div className={`${SIDE_PANE_BODY} flex flex-col gap-2 px-4 py-4`}>
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Braces className="h-3.5 w-3.5 text-muted-foreground" />
                      <span className="text-xs font-medium">{t('json.title')}</span>
                      <span className="text-[10px] bg-emerald-500/15 text-emerald-500 rounded px-1.5 py-0.5">{t('json.live')}</span>
                    </div>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => setJsonWrap((w) => !w)}
                        className={`flex items-center gap-1 text-[11px] transition-colors ${jsonWrap ? 'text-primary' : 'text-muted-foreground hover:text-foreground'}`}
                        title={jsonWrap ? t('json.unwrap') : t('json.wrapTitle')}
                      >
                        <WrapText className="h-3.5 w-3.5" />
                        {t('json.wrap')}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(jsonStr);
                          setJsonCopied(true);
                          setTimeout(() => setJsonCopied(false), 2000);
                        }}
                        className="flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground transition-colors"
                        title={t('json.copyTitle')}
                      >
                        {jsonCopied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                        {jsonCopied ? tc('copied') : tc('copy')}
                      </button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-6 w-6 text-muted-foreground hover:text-foreground ml-1"
                        onClick={() => setSidePanel('none')}
                        title={t('json.close')}
                        aria-label={t('json.close')}
                      >
                        <X className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                  <pre className={`flex-1 min-h-0 overflow-auto p-3 rounded-md border border-border bg-muted/20 text-[11px] leading-relaxed text-foreground font-mono ${jsonWrap ? 'whitespace-pre-wrap break-all' : 'whitespace-pre'}`}><code dangerouslySetInnerHTML={{ __html: highlightCode(jsonStr, 'json') }} /></pre>
                </div>
              </div>
            );
          })()}
        </div>

        {/* Version History Panel */}
        <div className="border-t border-border px-6 py-4">
          <button
            type="button"
            onClick={() => {
              const next = !versionsOpen;
              setVersionsOpen(next);
              if (next && versions.length === 0) loadVersions();
            }}
            className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors w-full text-left"
          >
            <History className="h-3.5 w-3.5" />
            <span>{t('versions.title')}</span>
            <ChevronRight className={cn('h-3.5 w-3.5 ml-auto transition-transform duration-200', versionsOpen && 'rotate-90')} />
          </button>

          <FoldPanel open={versionsOpen} lazy>
            <div className="mt-3 space-y-1">
              {versionsLoading && (
                <p className="text-xs text-muted-foreground py-2">{tc('loading')}</p>
              )}
              {!versionsLoading && versions.length === 0 && (
                <p className="text-xs text-muted-foreground py-2">{t('versions.empty')}</p>
              )}
              {versions.map((v: any) => (
                <div
                  key={v.id}
                  className="flex items-center justify-between gap-3 rounded-md px-3 py-2 text-xs hover:bg-muted/50 transition-colors"
                >
                  <div className="flex flex-col gap-0.5 min-w-0">
                    <span className="font-medium text-foreground">
                      {new Date(v.createdAt).toLocaleString()}
                    </span>
                    {v.author && (
                      <span className="text-muted-foreground truncate">{t('versions.by', { email: v.author })}</span>
                    )}
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 gap-1.5 text-xs shrink-0"
                    disabled={restoringVersion === v.id}
                    onClick={() => handleRestoreVersion(v.id)}
                  >
                    {restoringVersion === v.id
                      ? <Loader2 className="h-3 w-3 animate-spin" />
                      : <RotateCcw className="h-3 w-3" />
                    }
                    {t('versions.restore')}
                  </Button>
                </div>
              ))}
            </div>
          </FoldPanel>
        </div>

        <CardFooter className="justify-between gap-2 flex-wrap">
          {/* Preview URL panel */}
          {previewUrl && (
            <div className="flex items-center gap-2 flex-1 min-w-0 rounded-md border border-border bg-muted/30 px-3 py-2 text-xs">
              <span className="text-muted-foreground shrink-0 font-medium">{t('preview.draftView')}</span>
              <span className="truncate font-mono text-foreground flex-1 min-w-0">{previewUrl}</span>
              <button
                type="button"
                onClick={() => {
                  window.open(previewUrl, '_blank');
                }}
                className="shrink-0 text-primary hover:underline flex items-center gap-1 font-medium px-1.5 py-0.5 rounded hover:bg-primary/10 transition-colors"
                title={t('preview.openTitle')}
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>{t('preview.open')}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(window.location.origin + previewUrl);
                  setPreviewCopied(true);
                  setTimeout(() => setPreviewCopied(false), 2000);
                }}
                className="shrink-0 text-muted-foreground hover:text-foreground transition-colors p-1"
                title={t('preview.copy')}
                aria-label={t('preview.copy')}
              >
                {previewCopied ? <Check className="h-3.5 w-3.5 text-green-500" /> : <Copy className="h-3.5 w-3.5" />}
              </button>
            </div>
          )}
          <div className="flex items-center gap-2 ml-auto flex-wrap">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5"
              disabled={!entry}
              onClick={async () => {
                if (!entry || !contentType) return;
                try {
                  const res = await api.post(`/entries/${entry.id}/preview-url`);
                  const draftUrl = `/api/draft?secret=${encodeURIComponent(res.data.token)}&slug=${encodeURIComponent(entry.slug)}&type=${encodeURIComponent(contentType.name)}`;
                  setPreviewUrl(draftUrl);
                  window.open(draftUrl, '_blank');
                  toast.success(t('preview.launched'));
                } catch {
                  toast.error(t('preview.failed'));
                }
              }}
            >
              <Eye className="h-3.5 w-3.5" />
              {t('preview.live')}
            </Button>
            <Button variant="outline" onClick={() => guard(() => router.push('/pages'))}>{tc('cancel')}</Button>
            <Button data-save-shortcut type="submit" form="entry-form" disabled={submitting}>
              {submitting ? tc('saving') : t('edit.submit')}
            </Button>
          </div>
        </CardFooter>
      </Card>
    </div>
  );
}
