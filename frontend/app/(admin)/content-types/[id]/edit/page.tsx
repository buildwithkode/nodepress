'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter, useParams } from 'next/navigation';
import { Plus, ArrowLeft, Download, Braces, Copy, Check, PanelRight, WrapText, Shield, FileText, Lock } from 'lucide-react';
import {
  DndContext,
  closestCenter,
  DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  verticalListSortingStrategy,
  arrayMove,
} from '@dnd-kit/sortable';
import { SortableItem, useDragSensors } from '@/components/SortableItem';
import { toast } from 'sonner';
import { useTranslations } from 'use-intl';
import api from '@/lib/axios';
import { highlightCode } from '@/lib/highlight';
import { cn, humanizeName } from '@/lib/utils';
import { STICKY_HEADER, STICKY_PANE_ROW, MAIN_PANE, SIDE_PANE, SIDE_PANE_BODY, paneWidth } from '@/components/SidePane';
import { useStickyHeader } from '@/lib/use-sticky-header';
import { ExpandCollapseAll, useOpenRows } from '@/components/OpenRows';
import { FieldCardRow, FieldListHeader } from '@/components/FieldCardRow';
import { FieldSettingsTabs, SettingBlock, SettingRow, SettingSwitchRow } from '@/components/FieldSettings';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Textarea } from '@/components/ui/textarea';
import { Skeleton } from '@/components/ui/skeleton';
import { Card, CardContent, CardFooter, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { INDEXABLE_FIELD_TYPES } from '@/lib/indexable-fields';
import { RelationFieldOptions } from '@/components/RelationFieldOptions';
import { optionsForEditor, optionsForSave } from '@/lib/field-options';
import { SelectChoicesSource } from '@/components/ChoiceListField';
import {
  AddComponentDialog, AddComponentLayoutButton, ComponentFieldCard, InlineComponentBlock,
  continuesInlineRun, inlineEditorField, moveWithInlineRuns, removeInlineRun,
} from '@/components/ComponentFieldControls';
import { cleanFieldName, duplicateKeys, editorFieldKey, isComponentField, nestedDuplicates, takenKeys, toFieldKey } from '@/lib/field-keys';
import { SeoTypeSettings, reservedSlugList } from '@/components/SeoTypeSettings';
import { SingleEntrySetting, announceContentTypesChanged } from '@/components/SingleEntrySetting';
import { FieldConditionEditor } from '@/components/FieldConditionEditor';
import { FieldLabelNameInputs } from '@/components/FieldLabelNameInputs';
import { detectFieldChanges, useSchemaChangeCheck, FieldMigrations } from '@/components/SchemaChangeDialog';
import type { FieldCondition } from '@/lib/field-condition';
import { nestedRenames, withLoadedKeys, withoutLoadedKeys } from '@/lib/schema-editor-keys';
import { NestedFields, NestedLayouts, defaultOptionsFor } from '@/components/NestedFieldsEditor';
import { ImageFieldOptions } from '@/components/ItemLimits';
import { FieldWidthSelect, type FieldWidth } from '@/components/FieldWidth';
import { downloadBlob } from '@/lib/download';
import { useJsonPreviewOpen } from '@/lib/json-preview';
import { ButtonLink } from '@/components/ButtonLink';

// Labels come from contentTypes.fieldTypes.<value>.
const FIELD_TYPES = [
  { value: 'text' },
  { value: 'textarea' },
  { value: 'richtext' },
  { value: 'number' },
  { value: 'boolean' },
  { value: 'select' },
  { value: 'image' },
  { value: 'color' },
  { value: 'link' },
  { value: 'date' },
  { value: 'datetime' },
  { value: 'json' },
  { value: 'relation' },
  { value: 'repeater' },
  { value: 'flexible' },
  { value: 'group' },
];

interface SubField { name: string; type: string }
interface Layout   { name: string; label: string; fields: SubField[]; component?: string }
interface Field {
  _id:         string;
  name:        string;
  /** The field name, once typed or loaded; a new field without one follows its label. */
  key?:        string;
  label?:      string;
  /** Help text for the field, kept as loaded. */
  description?: string;
  type:        string;
  required:    boolean;
  indexed?:    boolean;
  showInList?: boolean;
  readRoles?:  string[];
  writeRoles?: string[];
  options?:    { subFields?: SubField[]; layouts?: Layout[]; choices?: string; relatedContentType?: string; cardinality?: string; mappedBy?: string; component?: string };
  condition?:  FieldCondition;
  width?:      FieldWidth;
  /** The key the field was loaded with — a different key on save is a rename. */
  _key?:       string;
  /** Inline component field: the component's name, and the field as saved (read-only here). */
  component?:  string;
  inline?:     any;
}

let _counter = 0;
function uid() { return `f-${Date.now()}-${_counter++}`; }

// Turn an editor field into the saved schema object: `name` is the field name
// (typed, loaded, or made from the label), `label` the wording editors see.
const buildSchemaField = (f: { name: string; key?: string; description?: string; type: string; required: boolean; indexed?: boolean; showInList?: boolean; readRoles?: string[]; writeRoles?: string[]; options?: any; condition?: FieldCondition; width?: string; inline?: any }) => f.inline ?? ({
  name: editorFieldKey(f),
  type: f.type,
  label: f.name.trim() || undefined,
  required: f.required,
  ...(f.indexed && INDEXABLE_FIELD_TYPES.has(f.type) ? { indexed: true } : {}),
  ...(f.showInList ? { showInList: true } : {}),
  ...(f.readRoles ? { readRoles: f.readRoles } : {}),
  ...(f.writeRoles ? { writeRoles: f.writeRoles } : {}),
  ...(f.options ? { options: optionsForSave(withoutLoadedKeys(f.options)) } : {}),
  ...(f.condition ? { condition: f.condition } : {}),
  ...(f.width ? { width: f.width } : {}),
  // Help text set outside this editor (API docs, seed scripts): keep it.
  ...(f.description ? { description: f.description } : {}),
});

/** Choices of a select field as typed in the editor (one per line or comma separated). */
const choiceList = (choices?: string) => (choices ?? '').split(/[\n,]/).map((c) => c.trim()).filter(Boolean);

/** The top level can also take a component (it opens the Add component dialog). */
const TOP_LEVEL_TYPES = [...FIELD_TYPES, { value: 'component' }];

/** Swap the row with id `id` for `rows` (a component picked as its type); appended when it's gone. */
function replaceRow<T extends { _id: string }>(list: T[], id: string | null, rows: T[]): T[] {
  const i = list.findIndex((f) => f._id === id);
  return i === -1 ? [...list, ...rows] : [...list.slice(0, i), ...rows, ...list.slice(i + 1)];
}

function FieldTypeSelect({
  value, onChange, types = FIELD_TYPES, className,
}: {
  value: string; onChange: (v: string) => void;
  types?: typeof FIELD_TYPES; className?: string;
}) {
  const t = useTranslations('contentTypes');
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className={className}><SelectValue /></SelectTrigger>
      <SelectContent>
        {types.map((ft) => <SelectItem key={ft.value} value={ft.value}>{t(`fieldTypes.${ft.value}`)}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

const ALL_METHODS = [
  { key: 'list',   verb: 'GET',    path: '' },
  { key: 'read',   verb: 'GET',    path: '/:slug' },
  { key: 'create', verb: 'POST',   path: '' },
  { key: 'update', verb: 'PUT',    path: '/:slug' },
  { key: 'delete', verb: 'DELETE', path: '/:slug' },
];

const VERB_COLOR: Record<string, string> = {
  GET:    'text-blue-400',
  POST:   'text-green-400',
  PUT:    'text-orange-400',
  DELETE: 'text-red-400',
};

export default function EditContentTypePage() {
  const t = useTranslations('contentTypes');
  const tc = useTranslations('common');
  const router = useRouter();
  const params = useParams() ?? {};
  const id = (params.id ?? '') as string;

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [name, setName] = useState('');
  // The API name the website reads. Loaded types keep theirs; a new type's follows its name until typed.
  const [apiName, setApiName] = useState<string | undefined>(undefined);
  const [nameError, setNameError] = useState('');
  const [fields, setFields] = useState<Field[]>([]);
  const rows = useOpenRows(fields.filter((f) => !isComponentField(f)).map((f) => f._id));
  const [allowedMethods, setAllowedMethods] = useState<string[]>(['list', 'read', 'create', 'update', 'delete']);
  const [urlPattern, setUrlPattern] = useState('');
  const [reservedSlugs, setReservedSlugs] = useState('');
  const [inSitemap, setInSitemap] = useState(true);
  const [singleEntry, setSingleEntry] = useState(false);
  const [jsonLd, setJsonLd] = useState('');
  const [savedKeys, setSavedKeys] = useState<string[]>([]);
  const schemaCheck = useSchemaChangeCheck(id);
  const { stickyHeaderRef, paneRowStyle } = useStickyHeader();
  const [jsonOpen, setJsonOpen] = useJsonPreviewOpen();
  // Phones start with the side pane closed: the form comes first.
  const [jsonCopied, setJsonCopied] = useState(false);
  const [jsonWrap, setJsonWrap] = useState(true);
  const [leftPct, setLeftPct] = useState(58);
  const containerRef = useRef<HTMLDivElement>(null);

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
  const [allContentTypes, setAllContentTypes] = useState<{ id: number; name: string; schema?: any[] }[]>([]);

  useEffect(() => {
    api.get('/content-types').then((r) => setAllContentTypes(r.data ?? [])).catch(() => {});
  }, []);

  const toggleMethod = (key: string) =>
    setAllowedMethods((prev) => prev.includes(key) ? prev.filter((m) => m !== key) : [...prev, key]);

  const sensors = useDragSensors();

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (over && active.id !== over.id) {
      setFields((prev) => {
        const oldIndex = prev.findIndex((f) => f._id === active.id);
        const newIndex = prev.findIndex((f) => f._id === over.id);
        // An inline component's fields move together.
        return prev.some((f) => f.component) ? moveWithInlineRuns(prev, oldIndex, newIndex) : arrayMove(prev, oldIndex, newIndex);
      });
    }
  };

  const computedName = (apiName?.trim() || name).trim().toLowerCase().replace(/[\s-]+/g, '_');
  const dupes = duplicateKeys(fields);
  // Row numbers: fields and components in schema order (an inline component's run counts once).
  const fieldNumbers: number[] = [];
  fields.reduce((n, _f, i) => (continuesInlineRun(fields, i) ? n : ((fieldNumbers[i] = n + 1), n + 1)), 0);

  // A schema field from the API → editor state, remembering the keys it was saved under.
  const editorField = (f: any, _id: string): Field => f.component
    ? { _id, ...inlineEditorField(f), _key: f.name }
    : { _id, ...f, _key: f.name, key: f.name, name: f.label ?? humanizeName(f.name), required: f.required ?? false, options: withLoadedKeys(optionsForEditor(f.options)) };

  useEffect(() => {
    api.get(`/content-types/${id}`)
      .then((res) => {
        const ct = res.data;
        setName(ct.displayName || humanizeName(ct.name));
        setApiName(ct.name);
        setAllowedMethods(ct.allowedMethods ?? ['list', 'read', 'create', 'update', 'delete']);
        setUrlPattern(ct.urlPattern ?? '');
        if (Array.isArray(ct.reservedSlugs)) setReservedSlugs(ct.reservedSlugs.join(', '));
        setInSitemap(ct.inSitemap !== false);
        setSingleEntry(ct.singleEntry === true);
        setJsonLd(ct.jsonLd ? (() => { try { return JSON.stringify(JSON.parse(ct.jsonLd), null, 2); } catch { return ct.jsonLd; } })() : '');
        setSavedKeys(ct.schema.map((f: any) => f.name));
        setFields(
          ct.schema.length > 0
            ? ct.schema.map((f: any) => editorField(f, uid()))
            : [{ _id: uid(), name: '', type: 'text', required: false }],
        );
      })
      .catch(() => { toast.error(t('editor.loadFailed')); router.push('/content-types'); })
      .finally(() => setLoading(false));
  }, [id]);

  /* ── Field mutations ─────────────────────────────────────────────────────── */
  const addField = () => { rows.markAdding(); setFields([...fields, { _id: uid(), name: '', type: 'text', required: false }]); };
  // The field whose type was set to "Component": the Add component dialog is open for it.
  const [componentFor, setComponentFor] = useState<string | null>(null);
  const removeField = (i: number) => setFields(fields.filter((_, idx) => idx !== i));
  // A copy below the field, opened, with its own name (`<name>_copy`) so the keys stay unique.
  const duplicateField = (i: number) => {
    rows.markAdding();
    setFields((prev) => {
      const src = prev[i];
      const taken = new Set(prev.map(editorFieldKey));
      const base = `${editorFieldKey(src) || 'field'}_copy`;
      let key = base;
      for (let n = 2; taken.has(key); n++) key = `${base}_${n}`;
      const copy: Field = {
        ...structuredClone(src),
        _id: uid(),
        _key: undefined,
        key,
        name: src.name.trim() ? `${src.name.trim()} ${t('editor.copySuffix')}` : '',
        options: src.options ? withoutLoadedKeys(structuredClone(src.options)) : undefined,
      };
      return [...prev.slice(0, i + 1), copy, ...prev.slice(i + 1)];
    });
  };
  const updateField = (i: number, key: keyof Field, val: any) => {
    const u = [...fields];
    if (key === 'type') {
      u[i] = { ...u[i], type: val, options: defaultOptionsFor(val) };
    } else { (u[i] as any)[key] = val; }
    setFields(u);
  };

  /* ── Submit ──────────────────────────────────────────────────────────────── */
  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) { setNameError(t('editor.nameRequired')); return; }
    setNameError('');
    if (dupes.size) { toast.error(t('editor.duplicateKeys', { keys: [...dupes].join(', ') })); return; }
    const nested = nestedDuplicates(fields);
    if (nested.length) {
      fields.forEach((f) => { if (nestedDuplicates([f]).length) rows.setRowOpen(f._id, true); });
      toast.error(t('editor.duplicateKeys', { keys: nested.join(', ') }));
      return;
    }
    const named = fields.filter((f) => editorFieldKey(f));
    // Inline component fields are renamed on /components, never by hand here.
    const changes = detectFieldChanges(savedKeys, named.map((f) => ({ key: editorFieldKey(f), original: f.component ? undefined : f._key })));
    const { removed } = changes;
    const renames = [...changes.renames, ...nestedRenames(named)];
    // Conditions point at field keys: follow renames, drop ones whose field is gone.
    const renamedKey = new Map(renames.map((r) => [r.from, r.to]));
    const keys = new Set(named.map((f) => editorFieldKey(f)));
    const validFields = named.map((f) => {
      const field = renamedKey.get(f.condition?.field ?? '') ?? f.condition?.field;
      return buildSchemaField({ ...f, condition: f.condition && field && keys.has(field) ? { ...f.condition, field } : undefined });
    });
    if (validFields.length === 0) { toast.error(t('editor.atLeastOneField')); return; }
    setSubmitting(true);
    try {
      let fieldMigrations: FieldMigrations | null | undefined;
      if (renames.length || removed.length || named.some((f) => f._key)) {
        fieldMigrations = await schemaCheck.check(validFields, renames, removed);
        if (fieldMigrations === null) return; // cancelled
      }
      const res = await api.put(`/content-types/${id}`, { name: computedName, displayName: name.trim(), schema: validFields, allowedMethods, urlPattern: urlPattern.trim() || null, reservedSlugs: reservedSlugList(reservedSlugs) ?? null, inSitemap, singleEntry, jsonLd: jsonLd.trim() || null, ...(fieldMigrations ? { fieldMigrations } : {}) });
      toast.success(t('editor.updated'));
      announceContentTypesChanged();
      // Stay here. What was just saved is now the starting point, or the next save would repeat these renames and removals.
      const cardIds = new Map(named.map((f) => [editorFieldKey(f), f._id]));
      setSavedKeys(res.data.schema.map((f: any) => f.name));
      setApiName(res.data.name);
      setFields(res.data.schema.map((f: any) => editorField(f, cardIds.get(f.name) ?? uid())));
    } catch (err: any) {
      toast.error(err.response?.data?.errors?.join('; ') || err.response?.data?.message || tc('somethingWentWrong'));
    } finally {
      setSubmitting(false);
    }
  };

  /* ── Loading skeleton ────────────────────────────────────────────────────── */
  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-40" />
        <Card>
          <CardHeader>
            <Skeleton className="h-6 w-48" />
            <Skeleton className="h-4 w-72 mt-1" />
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="space-y-1.5">
              <Skeleton className="h-4 w-12" />
              <Skeleton className="h-9 w-full" />
            </div>
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <Skeleton className="h-4 w-12" />
                <Skeleton className="h-8 w-24" />
              </div>
              <Skeleton className="h-11 w-full rounded-md" />
              <Skeleton className="h-11 w-full rounded-md" />
              <Skeleton className="h-11 w-full rounded-md" />
            </div>
          </CardContent>
          <CardFooter className="justify-end gap-2">
            <Skeleton className="h-9 w-20" />
            <Skeleton className="h-9 w-28" />
          </CardFooter>
        </Card>
      </div>
    );
  }

  /* ── Page ────────────────────────────────────────────────────────────────── */
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <ButtonLink
          href="/content-types"
          variant="ghost"
          size="sm"
          className="gap-1.5 text-muted-foreground"
        >
          <ArrowLeft className="h-4 w-4" /> {t('editor.backToList')}
        </ButtonLink>
        <div className="flex flex-wrap items-center gap-2">
          {!loading && (
            <>
              {computedName && (
                <>
                  <ButtonLink
                    href={`/pages?ct=${computedName}`}
                    variant="outline"
                    size="sm"
                    className="gap-1.5"

                    title={t('editor.viewEntriesTitle')}
                  >
                    <FileText className="h-4 w-4 text-blue-400" />
                    {t('editor.viewEntries')}
                  </ButtonLink>
                  <ButtonLink
                    href={`/users/permissions?tab=fields&ct=${computedName}`}
                    variant="outline"
                    size="sm"
                    className="gap-1.5"

                    title={t('editor.fieldPermissionsTitle')}
                  >
                    <Shield className="h-4 w-4 text-amber-400" />
                    {t('editor.fieldPermissions')}
                  </ButtonLink>
                </>
              )}
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5"
                onClick={() => {
                  const payload = {
                    nodepress: '1.0',
                    exportedAt: new Date().toISOString(),
                    contentType: { name, displayName: name.trim(), schema: fields.filter((f) => editorFieldKey(f)).map(buildSchemaField), allowedMethods, urlPattern: urlPattern.trim() || null, reservedSlugs: reservedSlugList(reservedSlugs) ?? null, inSitemap, singleEntry, jsonLd: jsonLd.trim() || null },
                  };
                  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
                  downloadBlob(blob, `${name}.json`);
                }}
              >
                <Download className="h-4 w-4" /> {t('editor.exportJson')}
              </Button>
            </>
          )}
        </div>
      </div>

      <Card className="bg-sidebar">
        <div ref={stickyHeaderRef} className={STICKY_HEADER}>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <CardTitle>{t('editor.editTitle')}</CardTitle>
              <CardDescription>
                {t('editor.editDescription')}
              </CardDescription>
            </div>
            <div className="flex items-start gap-2">
            <Button
              type="button"
              variant={jsonOpen ? 'secondary' : 'outline'}
              size="sm"
              className="h-7 gap-1.5 text-xs shrink-0 mt-1"
              onClick={() => setJsonOpen((v) => !v)}
            >
              <PanelRight className="h-3.5 w-3.5" />
              {jsonOpen ? t('editor.hideJson') : t('editor.showJson')}
            </Button>
            <Button data-save-shortcut type="submit" form="ct-form" size="sm" className="h-7 text-xs shrink-0 mt-1" disabled={submitting || dupes.size > 0}>
              {submitting ? tc('saving') : t('editor.saveChanges')}
            </Button>
            </div>
          </div>
        </CardHeader>
        </div>

        {/* Columns stretch to the form's height, so the side pane has room to stay in view (sticky). */}
        <div ref={containerRef} className={STICKY_PANE_ROW} style={paneRowStyle}>
          {/* Left pane: form */}
          <div style={paneWidth(jsonOpen ? leftPct : 100)} className={MAIN_PANE}>
          <form id="ct-form" onSubmit={onSubmit} className="space-y-6">
            {/* Name (what editors see) and API name (what the website reads), like a field's label and name */}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="ct-display-name">{tc('name')} <span className="text-destructive">*</span></Label>
                <Input
                  id="ct-display-name"
                  placeholder={t('editor.namePlaceholderEdit')}
                  value={name}
                  onChange={(e) => { setName(e.target.value); setNameError(''); }}
                />
                {nameError && <p className="text-xs text-destructive">{nameError}</p>}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ct-api-name">{t('editor.apiName')}</Label>
                <Input
                  id="ct-api-name"
                  className="font-mono"
                  value={apiName ?? computedName}
                  placeholder={computedName}
                  onChange={(e) => setApiName(cleanFieldName(e.target.value))}
                  spellCheck={false}
                  autoCapitalize="off"
                  autoComplete="off"
                />
                {computedName && (
                  <p className="text-xs text-muted-foreground">
                    {t('editor.apiEndpoint')}{' '}
                    <code className="rounded bg-muted px-1 py-0.5 font-mono text-xs">
                      GET /api/<strong>{computedName.replace(/_/g, '-')}</strong>
                    </code> {t('editor.apiNameRenameHint')}
                  </p>
                )}
              </div>
            </div>

            {/* Live preview page */}

            {/* Page address, sitemap and structured data */}
            <SingleEntrySetting value={singleEntry} onChange={setSingleEntry} />

            <SeoTypeSettings
              urlPattern={urlPattern} onUrlPattern={setUrlPattern}
              reservedSlugs={reservedSlugs} onReservedSlugs={setReservedSlugs}
              inSitemap={inSitemap} onInSitemap={setInSitemap}
              jsonLd={jsonLd} onJsonLd={setJsonLd}
              typePath={computedName.replace(/_/g, '-')}
            />

            {/* API Endpoints */}
            <div className="space-y-2">
              <Label>{t('editor.apiEndpoints')}</Label>
              <p className="text-xs text-muted-foreground">{t('editor.apiEndpointsHint')}</p>
              <div className="rounded-md border bg-muted/20 divide-y divide-border">
                {ALL_METHODS.map(({ key, verb, path }) => (
                  <label key={key} className="flex items-center gap-3 px-3 py-2 cursor-pointer select-none hover:bg-muted/40">
                    <Checkbox
                      checked={allowedMethods.includes(key)}
                      onCheckedChange={() => toggleMethod(key)}
                    />
                    <span className={`text-xs font-mono font-semibold w-14 shrink-0 ${VERB_COLOR[verb]}`}>{verb}</span>
                    <code className="min-w-0 flex-1 break-all text-xs font-mono text-muted-foreground">
                      /api/{(computedName || ':type').replace(/_/g, '-')}{path}
                    </code>
                    <span className="text-xs text-foreground shrink-0">{t(`methods.${key}`)}</span>
                  </label>
                ))}
              </div>
            </div>

            {/* Fields */}
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                <Label>{t('editor.fields')}</Label>
                <div className="flex items-center gap-2">
                  <ExpandCollapseAll count={fieldNumbers.filter(Boolean).length} onChange={rows.setAllOpen} />
                  <Button variant="outline" onClick={addField}>
                    <Plus className="h-4 w-4 mr-1.5" /> {t('editor.addField')}
                  </Button>
                </div>
              </div>

              <FieldListHeader />
              <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
                <SortableContext items={fields.filter((_f, i) => !continuesInlineRun(fields, i)).map((f) => f._id)} strategy={verticalListSortingStrategy}>
                  <div className="space-y-3">
              {fields.map((field, fi) => continuesInlineRun(fields, fi) ? null : isComponentField(field) ? (
                <SortableItem key={field._id} id={field._id}>
                  {(dragHandle) => field.component ? (
                    <InlineComponentBlock fields={fields} index={fi} duplicates={dupes} dragHandle={dragHandle} number={fieldNumbers[fi]}
                      onRemove={() => setFields(removeInlineRun(fields, fi))} />
                  ) : (
                    <ComponentFieldCard
                      field={field}
                      number={fieldNumbers[fi]}
                      duplicate={dupes.has(editorFieldKey(field))}
                      dragHandle={dragHandle}
                      onName={(v) => updateField(fi, 'name', v)}
                      onRequired={(v) => updateField(fi, 'required', v)}
                      onShowInList={(v) => updateField(fi, 'showInList', v)}
                      onRemove={() => removeField(fi)}
                      removeDisabled={fields.length === 1}
                    />
                  )}
                </SortableItem>
              ) : (
                <SortableItem key={field._id} id={field._id}>
                  {(dragHandle) => (
                  <FieldCardRow
                    open={rows.isOpen(field._id)}
                    onOpenChange={(open) => rows.setRowOpen(field._id, open)}
                    dragHandle={dragHandle}
                    number={fieldNumbers[fi]}
                    name={field.name}
                    fieldKey={editorFieldKey(field)}
                    type={field.type}
                    required={field.required}
                    duplicate={dupes.has(editorFieldKey(field))}
                    removeDisabled={fields.length === 1}
                    onRemove={() => removeField(fi)}
                    onDuplicate={() => duplicateField(fi)}
                    appear={rows.isNew(field._id)}
                  >
                  <FieldSettingsTabs
                    tabs={[
                      {
                        id: 'general',
                        label: t('editor.tabGeneral'),
                        content: (
                          <>
                            <FieldLabelNameInputs
                              label={field.name}
                              onLabelChange={(v) => updateField(fi, 'name', v)}
                              name={field.key}
                              onNameChange={(v) => updateField(fi, 'key', v)}
                              fieldKey={editorFieldKey(field)}
                              saved={!!field._key}
                              duplicate={dupes.has(editorFieldKey(field))}
                              labelPlaceholder={field.key ? humanizeName(field.key) : undefined}
                              typeField={
                                <FieldTypeSelect
                                  value={field.type}
                                  types={TOP_LEVEL_TYPES}
                                  onChange={(val) => val === 'component' ? setComponentFor(field._id) : updateField(fi, 'type', val)}
                                  className="w-full"
                                />
                              }
                            />
                            {field.type === 'image' && (
                              <SettingBlock>
                                <ImageFieldOptions options={field.options} onChange={(o) => updateField(fi, 'options', o)} />
                              </SettingBlock>
                            )}
                            {field.type === 'select' && (
                              <SettingBlock>
                                <SelectChoicesSource options={field.options} onChange={(o) => updateField(fi, 'options', o)}>
                                  <div className="space-y-1">
                                    <Label className="text-xs text-muted-foreground">{t('editor.choices')}</Label>
                                    <Textarea
                                      placeholder={t('editor.choicesPlaceholder')}
                                      value={field.options?.choices ?? ''}
                                      onChange={(e) => updateField(fi, 'options', { ...field.options, choices: e.target.value })}
                                      rows={2}
                                      className="resize-none"
                                    />
                                  </div>
                                </SelectChoicesSource>
                              </SettingBlock>
                            )}
                            {field.type === 'relation' && (
                              <SettingBlock>
                                <RelationFieldOptions
                                  options={field.options}
                                  onChange={(o) => updateField(fi, 'options', { ...field.options, ...o })}
                                  contentTypes={allContentTypes}
                                  currentType={computedName}
                                />
                              </SettingBlock>
                            )}
                            {/* Repeater / group sub-fields and flexible layouts — they nest (see NestedFieldsEditor) */}
                            {(field.type === 'repeater' || field.type === 'group') && field.options?.subFields && !field.options.component && (
                              <SettingBlock>
                                <NestedFields
                                  kind={field.type}
                                  fields={field.options.subFields}
                                  depth={1}
                                  onChange={(subFields) => updateField(fi, 'options', { ...field.options, subFields })}
                                  options={field.options}
                                  onOptionsChange={(o) => updateField(fi, 'options', o)}
                                />
                              </SettingBlock>
                            )}
                            {field.type === 'flexible' && field.options?.layouts && (
                              <SettingBlock>
                                <NestedLayouts
                                  layouts={field.options.layouts}
                                  depth={1}
                                  onChange={(layouts) => updateField(fi, 'options', { ...field.options, layouts })}
                                  actions={
                                    <AddComponentLayoutButton
                                      taken={new Set(field.options.layouts.map((l) => toFieldKey(l.name)).filter(Boolean))}
                                      onAdd={(l) => updateField(fi, 'options', { ...field.options, layouts: [...field.options!.layouts!, l] })}
                                    />
                                  }
                                />
                              </SettingBlock>
                            )}
                          </>
                        ),
                      },
                      {
                        id: 'validation',
                        label: t('editor.tabValidation'),
                        content: (
                          <SettingSwitchRow label={t('editor.required')} help={t('editor.requiredHelp')} checked={!!field.required} onCheckedChange={(c) => updateField(fi, 'required', c)} />
                        ),
                      },
                      {
                        id: 'presentation',
                        label: t('editor.tabPresentation'),
                        content: (
                          <>
                            <SettingRow label={t('editor.width')} help={t('editor.widthHelp')}>
                              <FieldWidthSelect value={field.width} onChange={(w) => updateField(fi, 'width', w)} />
                            </SettingRow>
                            <SettingSwitchRow label={t('editor.showInList')} help={t('editor.showInListHint')} checked={!!field.showInList} onCheckedChange={(c) => updateField(fi, 'showInList', c)} />
                          </>
                        ),
                      },
                      {
                        id: 'logic',
                        label: t('editor.tabLogic'),
                        content: (
                          <SettingRow label={t('editor.logic')} help={t('editor.logicHelp')}>
                            <FieldConditionEditor
                              condition={field.condition}
                              onChange={(c) => updateField(fi, 'condition', c)}
                              siblings={fields
                                .filter((o) => o._id !== field._id && editorFieldKey(o))
                                .map((o) => ({ key: editorFieldKey(o), label: o.name.trim() || editorFieldKey(o), type: o.type, choices: o.type === 'select' ? choiceList(o.options?.choices) : undefined }))}
                            />
                          </SettingRow>
                        ),
                      },
                      {
                        id: 'advanced',
                        label: t('editor.tabAdvanced'),
                        content: (INDEXABLE_FIELD_TYPES.has(field.type) || computedName) ? (
                          <>
                            {INDEXABLE_FIELD_TYPES.has(field.type) && (
                              <SettingSwitchRow label={t('editor.indexed')} help={t('editor.indexedHint')} checked={!!field.indexed} onCheckedChange={(c) => updateField(fi, 'indexed', c)} />
                            )}
                            {computedName && (
                              <SettingRow label={t('editor.fieldAccess')} help={t('editor.fieldAccessHelp')}>
                                <ButtonLink
                                  href={`/users/permissions?tab=fields&ct=${computedName}`}
                                  variant="outline"
                                  size="sm"
                                  className={cn(
                                    (field.readRoles && field.readRoles.length > 0) || (field.writeRoles && field.writeRoles.length > 0)
                                      ? 'border-amber-500/50 text-amber-500'
                                      : undefined,
                                  )}
                                  title={t('editor.fieldAccessTitle')}
                                >
                                  <Shield className="h-3.5 w-3.5" /> {t('editor.fieldAccessOpen')}
                                </ButtonLink>
                              </SettingRow>
                            )}
                          </>
                        ) : null,
                      },
                    ]}
                  />
                  </FieldCardRow>
                  )}
                </SortableItem>
              ))}
                  </div>
                </SortableContext>

              {/* Bottom controls — duplicate of the header buttons, only once
                  the list is long enough that the header has scrolled away */}
              {fieldNumbers.filter(Boolean).length >= 4 && (
                <div className="flex items-center justify-end gap-2 mt-3">
                  <Button variant="outline" onClick={addField}>
                    <Plus className="h-4 w-4 mr-1.5" /> {t('editor.addField')}
                  </Button>
                </div>
              )}

              </DndContext>

              {/* "Component" picked as a field's type: the component replaces that field */}
              <AddComponentDialog
                open={componentFor !== null}
                onOpenChange={(open) => { if (!open) setComponentFor(null); }}
                taken={takenKeys(fields.filter((f) => f._id !== componentFor))}
                onAdd={(f) => setFields((prev) => replaceRow(prev, componentFor, [{ _id: uid(), ...f }]))}
                onAddInline={(fs) => setFields((prev) => replaceRow(prev, componentFor, fs.map((f) => ({ _id: uid(), ...inlineEditorField(f) }))))}
              />

            </div>
          </form>
          </div>

          {/* Drag handle */}
          {jsonOpen && (
            <div
              onMouseDown={onDragStart}
              className="relative hidden w-px self-stretch shrink-0 cursor-col-resize lg:block group select-none bg-border hover:bg-primary/40 transition-colors"
            >
              <div className="absolute inset-y-0 -left-2 -right-2" />
            </div>
          )}

          {/* Right pane: JSON schema preview */}
          {jsonOpen && (() => {
            const liveJson = {
              name: computedName || '(unnamed)',
              displayName: name.trim() || '(unnamed)',
              schema: fields.filter((f) => editorFieldKey(f)).map(buildSchemaField),
              allowedMethods,
            };
            const jsonStr = JSON.stringify(liveJson, null, 2);
            return (
              <div style={paneWidth(100 - leftPct)} className={SIDE_PANE}>
                {/* Stays in view just below the sticky top bar (h-14); the JSON scrolls inside. */}
                <div className={`${SIDE_PANE_BODY} flex flex-col gap-2 px-4 py-4`}>
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Braces className="h-3.5 w-3.5 text-muted-foreground" />
                      <span className="text-xs font-medium">{t('editor.jsonPreview')}</span>
                      <span className="text-[10px] bg-emerald-500/15 text-emerald-500 rounded px-1.5 py-0.5">{t('editor.live')}</span>
                    </div>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => setJsonWrap((w) => !w)}
                        className={`flex items-center gap-1 text-[11px] transition-colors ${jsonWrap ? 'text-primary' : 'text-muted-foreground hover:text-foreground'}`}
                        title={jsonWrap ? t('editor.disableWrap') : t('editor.wrapLines')}
                      >
                        <WrapText className="h-3.5 w-3.5" />
                        {t('editor.wrap')}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(jsonStr);
                          setJsonCopied(true);
                          setTimeout(() => setJsonCopied(false), 2000);
                        }}
                        className="flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground transition-colors"
                        title={t('editor.copyJson')}
                      >
                        {jsonCopied ? <Check className="h-3.5 w-3.5 text-green-500" /> : <Copy className="h-3.5 w-3.5" />}
                        {jsonCopied ? tc('copied') : tc('copy')}
                      </button>
                    </div>
                  </div>
                  <pre className={`flex-1 min-h-0 overflow-auto p-3 rounded-md border border-border bg-muted/20 text-[11px] leading-relaxed text-foreground font-mono ${jsonWrap ? 'whitespace-pre-wrap break-all' : 'whitespace-pre'}`}><code dangerouslySetInnerHTML={{ __html: highlightCode(jsonStr, 'json') }} /></pre>
                </div>
              </div>
            );
          })()}
        </div>

        {schemaCheck.dialog}
        <CardFooter className="justify-end gap-2">
          <ButtonLink href="/content-types" variant="outline">{tc('cancel')}</ButtonLink>
          <Button data-save-shortcut type="submit" form="ct-form" disabled={submitting || dupes.size > 0}>
            {submitting ? tc('saving') : t('editor.saveChanges')}
          </Button>
        </CardFooter>
      </Card>
    </div>
  );
}
