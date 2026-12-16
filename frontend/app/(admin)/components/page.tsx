'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext, arrayMove, sortableKeyboardCoordinates, verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { Plus, Pencil, Trash2, Blocks, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { useTranslations } from 'use-intl';
import api from '@/lib/axios';
import { SortableTableRow } from '@/components/SortableTableRow';
import { useAuth } from '@/context/AuthContext';
import { canEdit } from '@/lib/access';
import { optionsForEditor, optionsForSave } from '@/lib/field-options';
import { nestedRenames, withLoadedKeys, withoutLoadedKeys } from '@/lib/schema-editor-keys';
import { nameFromLabel } from '@/lib/field-keys';
import { FieldLabelNameInputs } from '@/components/FieldLabelNameInputs';
import { FieldCardRow, FieldListHeader } from '@/components/FieldCardRow';
import { FieldSettingsTabs, SettingBlock, SettingRow, SettingSwitchRow } from '@/components/FieldSettings';
import { SortableItem } from '@/components/SortableItem';
import { ExpandCollapseAll, useOpenRows } from '@/components/OpenRows';
import { NestedFields, NestedLayouts, defaultOptionsFor } from '@/components/NestedFieldsEditor';
import { ImageFieldOptions } from '@/components/ItemLimits';
import { SelectChoicesSource } from '@/components/ChoiceListField';
import { FieldWidthSelect, type FieldWidth } from '@/components/FieldWidth';
import { cn, ctLabel, humanizeName } from '@/lib/utils';
import type { ReusableComponent } from '@/components/ComponentFieldControls';
import { Button } from '@/components/ui/button';
import { FIELD_TYPE_BADGE } from '@/lib/field-type-badge';
import { Input } from '@/components/ui/input';
import { SearchInput } from '@/components/ui/search-input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Textarea } from '@/components/ui/textarea';
import { Skeleton } from '@/components/ui/skeleton';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from '@/components/ui/dialog';
import {
  AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogFooter,
  AlertDialogTitle, AlertDialogDescription, AlertDialogAction, AlertDialogCancel,
} from '@/components/ui/alert-dialog';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/table';

// A component's fields sit inside a group, repeater or layout where they're used, so
// they may be repeaters, groups or flexible fields too — nesting up to MAX_NESTING
// levels (see NestedFieldsEditor) — but can't use other components.
const FIELD_TYPES = ['text', 'textarea', 'richtext', 'number', 'boolean', 'select', 'image', 'color', 'link', 'date', 'datetime', 'json', 'relation', 'repeater', 'group', 'flexible'];

// inline: `field` is the first inserted field and `fields` all of them; layout: `field` is the flexible field.
interface Usage {
  contentTypeId: number; contentType: string; displayName: string | null;
  field: string; type: 'group' | 'repeater' | 'inline' | 'layout'; layout?: string; subField?: string; fields?: string[];
}
type Component = ReusableComponent & { usage: Usage[] };

// `_key`: the key a saved field was loaded with — a different key on save is a rename.
// `name`: the field name, once loaded or typed; a new field without one follows its label.
/** `_id` is the editor's own row id (drag and open/closed), never saved. */
interface DraftField { _id: string; label: string; description?: string; name?: string; type: string; required: boolean; width?: FieldWidth; options?: any; _key?: string }
interface Draft { id?: number; displayName: string; name: string; description: string; fields: DraftField[] }

let _counter = 0;
const uid = () => `cf-${Date.now()}-${_counter++}`;
const newField = (): DraftField => ({ _id: uid(), label: '', type: 'text', required: false });

const toSnakeCase = (s: string) => s.trim().toLowerCase().replace(/[\s-]+/g, '_');
/** The key a draft field saves under. */
const draftKey = (f: DraftField) => (f.name?.trim() ? toSnakeCase(f.name) : nameFromLabel(f.label));
const emptyDraft = (): Draft => ({ displayName: '', name: '', description: '', fields: [newField()] });

const toDraft = (c: Component): Draft => ({
  id: c.id,
  displayName: c.displayName ?? '',
  name: c.name,
  description: c.description ?? '',
  fields: c.fields.map((f) => ({ _id: uid(), label: f.label ?? humanizeName(f.name), description: (f as any).description, name: f.name, type: f.type, required: !!f.required, width: (f as any).width, options: withLoadedKeys(optionsForEditor(f.options)), _key: f.name })),
});

const fieldForSave = (f: DraftField) => ({
  name: draftKey(f),
  label: f.label.trim() || undefined,
  type: f.type,
  required: f.required,
  ...(f.width ? { width: f.width } : {}),
  ...(f.options ? { options: optionsForSave(withoutLoadedKeys(f.options)) } : {}),
  // Help text set outside this editor: keep it.
  ...(f.description ? { description: f.description } : {}),
});

/** One link per content type: a type can use the same component more than once. */
const usedByTypes = (usage: Usage[]) => [...new Map(usage.map((u) => [u.contentTypeId, u])).values()];

export default function ComponentsPage() {
  const t = useTranslations('components');
  const tct = useTranslations('contentTypes');
  const { user } = useAuth();
  const canEditModel = canEdit(user, 'content_model');
  const [components, setComponents] = useState<Component[]>([]);
  const [contentTypes, setContentTypes] = useState<{ id: number; name: string; displayName?: string | null }[]>([]);
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [nameTouched, setNameTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<Component | null>(null);
  const [search, setSearch] = useState('');

  // Matches the name, label, description or a field name. Rows keep their number in the
  // whole list, and dragging waits until the search is cleared (it orders the whole list).
  const query = search.trim().toLowerCase();
  const searching = query !== '';
  const shown = searching
    ? components.filter((c) => [c.name, c.displayName ?? '', c.description ?? '', ...c.fields.map((f) => f.name)]
        .some((text) => text.toLowerCase().includes(query)))
    : components;

  const load = async () => {
    try {
      const res = await api.get('/components');
      setComponents(res.data ?? []);
      return res.data as Component[];
    } catch {
      toast.error(t('loadFailed'));
      return [];
    } finally {
      setLoading(false);
    }
  };

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const handleDragEnd = async ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const moved = arrayMove(
      components,
      components.findIndex((c) => c.id === active.id),
      components.findIndex((c) => c.id === over.id),
    );
    setComponents(moved);
    try {
      await api.put('/components/order', { ids: moved.map((c) => c.id) });
    } catch (err: any) {
      toast.error(err.response?.data?.message || t('reorderFailed'));
      await load();
    }
  };

  useEffect(() => {
    load().then((list) => {
      // ?edit=<name> — the content type editors link here from a component field.
      const edit = new URLSearchParams(window.location.search).get('edit');
      const c = edit ? list.find((x) => x.name === edit) : undefined;
      if (c && canEditModel) openEdit(c);
    });
    api.get('/content-types').then((r) => setContentTypes(r.data ?? [])).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const openCreate = () => { setDraft(emptyDraft()); setNameTouched(false); };
  const openEdit = (c: Component) => { setDraft(toDraft(c)); setNameTouched(true); };

  const patch = (p: Partial<Draft>) => setDraft((d) => (d ? { ...d, ...p } : d));
  const patchField = (i: number, p: Partial<DraftField>) =>
    setDraft((d) => d ? { ...d, fields: d.fields.map((f, idx) => (idx === i ? { ...f, ...p } : f)) } : d);
  const setType = (i: number, type: string) => patchField(i, { type, options: defaultOptionsFor(type) });
  const fieldRows = useOpenRows(draft?.fields.map((f) => f._id) ?? []);
  const addField = () => { fieldRows.markAdding(); patch({ fields: [...(draft?.fields ?? []), newField()] }); };
  const removeField = (id: string) => setDraft((d) => d ? { ...d, fields: d.fields.filter((f) => f._id !== id) } : d);
  // A copy below the field, opened, named `<name>_copy` so the keys stay unique.
  const duplicateField = (id: string) => {
    fieldRows.markAdding();
    setDraft((d) => {
      if (!d) return d;
      const i = d.fields.findIndex((f) => f._id === id);
      const src = d.fields[i];
      const taken = new Set(d.fields.map(draftKey));
      const base = `${draftKey(src) || 'field'}_copy`;
      let name = base;
      for (let n = 2; taken.has(name); n++) name = `${base}_${n}`;
      const copy: DraftField = {
        ...structuredClone(src),
        _id: uid(),
        _key: undefined,
        name,
        label: src.label.trim() ? `${src.label.trim()} ${tct('editor.copySuffix')}` : '',
        options: src.options ? withoutLoadedKeys(structuredClone(src.options)) : undefined,
      };
      return { ...d, fields: [...d.fields.slice(0, i + 1), copy, ...d.fields.slice(i + 1)] };
    });
  };
  const handleFieldDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    setDraft((d) => d ? {
      ...d,
      fields: arrayMove(d.fields, d.fields.findIndex((f) => f._id === active.id), d.fields.findIndex((f) => f._id === over.id)),
    } : d);
  };

  const save = async () => {
    if (!draft) return;
    const name = toSnakeCase(draft.name || draft.displayName);
    const fields = draft.fields.filter((f) => draftKey(f)).map(fieldForSave);
    if (!name) { toast.error(t('editor.nameRequired')); return; }
    if (!fields.length) { toast.error(t('editor.atLeastOneField')); return; }
    // Renamed fields: existing entries in every content type using the component follow.
    const keys = new Set(fields.map((f) => f.name));
    const loaded = new Set(draft.fields.map((f) => f._key).filter(Boolean));
    const renames = draft.fields
      .filter((f) => f._key && draftKey(f) && draftKey(f) !== f._key && !keys.has(f._key) && !loaded.has(draftKey(f)))
      .map((f) => ({ from: f._key!, to: draftKey(f) }))
      // …and renames inside the component's repeaters, groups and layouts, as paths within it.
      .concat(nestedRenames(draft.fields.filter((f) => draftKey(f)).map((f) => ({ name: draftKey(f), type: f.type, options: f.options }))));
    const body = {
      name, displayName: draft.displayName.trim(), description: draft.description.trim(), fields,
      ...(draft.id && renames.length ? { fieldMigrations: { renames } } : {}),
    };
    setSaving(true);
    try {
      if (draft.id) {
        const res = await api.put(`/components/${draft.id}`, body);
        const updated: { name: string }[] = res.data.updatedContentTypes ?? [];
        toast.success(t('editor.updated', { count: updated.length }));
        if (res.data.propagationErrors?.length) toast.error(res.data.propagationErrors.join('; '));
      } else {
        await api.post('/components', body);
        toast.success(t('editor.created'));
      }
      setDraft(null);
      await load();
    } catch (err: any) {
      toast.error(err.response?.data?.errors?.join('; ') || err.response?.data?.message || t('saveFailed'));
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    try {
      await api.delete(`/components/${deleting.id}`);
      toast.success(t('deleted'));
      await load();
    } catch (err: any) {
      toast.error(err.response?.data?.message || t('deleteFailed'));
    } finally {
      setDeleting(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <h2 className="flex items-center gap-2 text-lg font-semibold"><Blocks className="h-5 w-5" /> {t('title')}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{t('description')}</p>
        </div>
        {canEditModel && (
          <Button className="shrink-0" onClick={openCreate}><Plus className="h-4 w-4 mr-1.5" /> {t('new')}</Button>
        )}
      </div>
      <div className="overflow-x-auto">
          <div className="mb-4 w-full sm:max-w-xs">
            <SearchInput placeholder={t('searchPlaceholder')} value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <DndContext id="components-order" sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
          {/* Fixed layout: Name, Fields and Used by share the width equally. Small screens keep the name and the actions. */}
          <Table className="table-fixed">
            <TableHeader>
              <TableRow>
                <TableHead className="w-20 whitespace-nowrap">{t('columns.number')}</TableHead>
                <TableHead>{t('columns.name')}</TableHead>
                <TableHead className="hidden lg:table-cell">{t('columns.fields')}</TableHead>
                <TableHead className="hidden lg:table-cell">{t('columns.usedBy')}</TableHead>
                {canEditModel && <TableHead className="w-24 text-right">{t('columns.actions')}</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                Array.from({ length: 3 }).map((_, i) => (
                  <TableRow key={i}>
                    <TableCell><Skeleton className="h-4 w-8" /></TableCell>
                    <TableCell><Skeleton className="h-4 w-full max-w-32" /></TableCell>
                    <TableCell className="hidden lg:table-cell"><Skeleton className="h-4 w-48" /></TableCell>
                    <TableCell className="hidden lg:table-cell"><Skeleton className="h-4 w-24" /></TableCell>
                    {canEditModel && <TableCell><Skeleton className="h-4 w-16 ml-auto" /></TableCell>}
                  </TableRow>
                ))
              ) : shown.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={canEditModel ? 5 : 4} className="py-12 text-center text-muted-foreground">{searching ? t('noMatch') : t('empty')}</TableCell>
                </TableRow>
              ) : (
                <SortableContext items={shown.map((c) => c.id)} strategy={verticalListSortingStrategy}>
                {shown.map((c) => (
                <SortableTableRow key={c.id} id={c.id} number={components.indexOf(c) + 1} canDrag={canEditModel && !searching} handleLabel={t('dragToReorder')} onClick={canEditModel ? () => openEdit(c) : undefined}>
                  <TableCell className="align-top py-3">
                    <div className="font-medium">{c.displayName || humanizeName(c.name)}</div>
                    <code className="block text-xs text-muted-foreground font-mono break-all">{c.name}</code>
                    {c.description && <p className="text-xs text-muted-foreground mt-1">{c.description}</p>}
                  </TableCell>
                  <TableCell className="hidden lg:table-cell align-top py-3">
                    <div className="flex flex-wrap gap-1">
                      {c.fields.map((f) => (
                        <span
                          key={f.name}
                          className={cn(
                            'inline-flex items-center rounded px-2 py-0.5 text-[11px] font-mono font-medium shadow-xs',
                            FIELD_TYPE_BADGE[f.type] ?? 'bg-muted text-muted-foreground',
                          )}
                        >
                          {f.name}<span className="ml-1 font-normal opacity-70">{tct(`fieldTypes.${f.type}`)}</span>
                        </span>
                      ))}
                    </div>
                  </TableCell>
                  <TableCell className="hidden lg:table-cell align-top py-3 text-sm">
                    {c.usage.length === 0 ? (
                      <span className="text-muted-foreground">{t('unused')}</span>
                    ) : (
                      <p className="leading-relaxed">
                        {usedByTypes(c.usage).map((u, i) => (
                          <span key={u.contentTypeId}>
                            {i > 0 && ', '}
                            <Link href={`/content-types/${u.contentTypeId}/edit`} className="hover:underline">
                              {ctLabel({ name: u.contentType, displayName: u.displayName })}
                            </Link>
                          </span>
                        ))}
                      </p>
                    )}
                  </TableCell>
                  {canEditModel && (
                    <TableCell className="align-top py-3 text-right whitespace-nowrap">
                      <Button variant="ghost" size="icon-sm" onClick={() => openEdit(c)} title={t('edit')}>
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      {(() => {
                        // A disabled button gets no hover, so the reason sits on a wrapper.
                        const blocked = c.usage.length > 0
                          ? t('inUse', { where: usedByTypes(c.usage).map((u) => ctLabel({ name: u.contentType, displayName: u.displayName })).join(', ') })
                          : null;
                        return (
                          <span className="inline-flex" title={blocked ?? undefined}>
                            <Button
                              variant="ghost" size="icon-sm"
                              className="text-destructive hover:text-destructive hover:bg-destructive/10"
                              disabled={!!blocked}
                              title={blocked ? undefined : t('delete')}
                              aria-label={blocked ?? t('delete')}
                              onClick={() => setDeleting(c)}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </span>
                        );
                      })()}
                    </TableCell>
                  )}
                </SortableTableRow>
                ))}
                </SortableContext>
              )}
            </TableBody>
          </Table>
          </DndContext>
      </div>

      {/* Create / edit */}
      <Dialog open={!!draft} onOpenChange={(o) => { if (!o) setDraft(null); }}>
        <DialogContent scrollBody className="bg-sidebar sm:max-w-4xl">
          {/* A line under the heading, across the popup's full width */}
          <DialogHeader className="-mx-6 border-b px-6 pb-4">
            <DialogTitle>{draft?.id ? t('editor.editTitle') : t('editor.newTitle')}</DialogTitle>
            <DialogDescription>{t('editor.hint')}</DialogDescription>
          </DialogHeader>
          {draft && (
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>{t('editor.displayName')}</Label>
                  <Input
                    value={draft.displayName}
                    placeholder={t('editor.displayNamePlaceholder')}
                    onChange={(e) => patch({ displayName: e.target.value, ...(nameTouched ? {} : { name: toSnakeCase(e.target.value) }) })}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>{t('editor.name')}</Label>
                  <Input
                    value={draft.name}
                    className="font-mono"
                    onChange={(e) => { setNameTouched(true); patch({ name: e.target.value }); }}
                  />
                  {draft.id && <p className="text-xs text-muted-foreground">{t('editor.renameHint')}</p>}
                </div>
              </div>
              <div className="space-y-1.5">
                <Label>{t('editor.descriptionLabel')}</Label>
                <Textarea rows={2} className="resize-none" value={draft.description} onChange={(e) => patch({ description: e.target.value })} />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <Label>{t('editor.fields')}</Label>
                  <ExpandCollapseAll count={draft.fields.length} onChange={fieldRows.setAllOpen} />
                </div>
                <FieldListHeader />
                <DndContext id="component-fields" sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleFieldDragEnd}>
                <SortableContext items={draft.fields.map((f) => f._id)} strategy={verticalListSortingStrategy}>
                <div className="space-y-2">
                {draft.fields.map((f, i) => (
                  <SortableItem key={f._id} id={f._id}>
                  {(dragHandle) => (
                  <FieldCardRow
                    open={fieldRows.isOpen(f._id)}
                    onOpenChange={(open) => fieldRows.setRowOpen(f._id, open)}
                    dragHandle={dragHandle}
                    number={i + 1}
                    name={f.label}
                    fieldKey={draftKey(f)}
                    type={f.type}
                    required={f.required}
                    removeDisabled={draft.fields.length === 1}
                    onRemove={() => removeField(f._id)}
                    onDuplicate={() => duplicateField(f._id)}
                    appear={fieldRows.isNew(f._id)}
                  >
                    <FieldSettingsTabs
                      tabs={[
                        {
                          id: 'general',
                          label: tct('editor.tabGeneral'),
                          content: (
                            <>
                    <FieldLabelNameInputs
                      label={f.label}
                      onLabelChange={(label) => patchField(i, { label })}
                      name={f.name}
                      onNameChange={(name) => patchField(i, { name })}
                      fieldKey={draftKey(f)}
                      saved={!!f._key}
                      labelPlaceholder={f.name ? humanizeName(f.name) : undefined}
                      typeField={
                        <Select value={f.type} onValueChange={(v) => setType(i, String(v))}>
                          <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            {FIELD_TYPES.map((ft) => <SelectItem key={ft} value={ft}>{tct(`fieldTypes.${ft}`)}</SelectItem>)}
                          </SelectContent>
                        </Select>
                      }
                    />
                    {(f.type === 'repeater' || f.type === 'group') && (
                      <SettingBlock><NestedFields
                        kind={f.type}
                        fields={f.options?.subFields ?? []}
                        depth={2}
                        onChange={(subFields) => patchField(i, { options: { ...f.options, subFields } })}
                        options={f.options}
                        onOptionsChange={(o) => patchField(i, { options: o })}
                      /></SettingBlock>
                    )}
                    {f.type === 'flexible' && (
                      <SettingBlock><NestedLayouts
                        layouts={f.options?.layouts ?? []}
                        depth={2}
                        onChange={(layouts) => patchField(i, { options: { ...f.options, layouts } })}
                      /></SettingBlock>
                    )}

                    {f.type === 'image' && (
                      <SettingBlock><ImageFieldOptions options={f.options} onChange={(o) => patchField(i, { options: o })} /></SettingBlock>
                    )}
                    {f.type === 'select' && (
                      <SettingBlock><SelectChoicesSource options={f.options} onChange={(o) => patchField(i, { options: o })}>
                        <div className="space-y-1">
                          <Label className="text-xs text-muted-foreground">{t('editor.choices')}</Label>
                          <Textarea
                            rows={2} className="resize-none" placeholder={t('editor.choicesPlaceholder')}
                            value={f.options?.choices ?? ''}
                            onChange={(e) => patchField(i, { options: { ...f.options, choices: e.target.value } })}
                          />
                        </div>
                      </SelectChoicesSource></SettingBlock>
                    )}

                    {f.type === 'relation' && (
                      <SettingBlock className="grid gap-2 sm:grid-cols-2">
                        <div className="space-y-1">
                          <Label className="text-xs text-muted-foreground">{t('editor.relatedType')}</Label>
                          <Select
                            value={f.options?.relatedContentType ?? ''}
                            onValueChange={(v) => patchField(i, { options: { ...f.options, relatedContentType: String(v) } })}
                          >
                            <SelectTrigger className="w-full"><SelectValue placeholder={t('editor.chooseType')} /></SelectTrigger>
                            <SelectContent>
                              {contentTypes.map((ct) => <SelectItem key={ct.name} value={ct.name}>{ctLabel(ct)}</SelectItem>)}
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="space-y-1">
                          <Label className="text-xs text-muted-foreground">{t('editor.cardinality')}</Label>
                          <Select
                            value={f.options?.cardinality ?? 'one'}
                            onValueChange={(v) => patchField(i, { options: { ...f.options, cardinality: String(v) } })}
                          >
                            <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                            <SelectContent>
                              <SelectItem value="one">{t('kind.one')}</SelectItem>
                              <SelectItem value="many">{t('kind.many')}</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                      </SettingBlock>
                    )}
                            </>
                          ),
                        },
                        {
                          id: 'validation',
                          label: tct('editor.tabValidation'),
                          content: <SettingSwitchRow label={t('editor.required')} help={tct('editor.requiredHelp')} checked={f.required} onCheckedChange={(c) => patchField(i, { required: c })} />,
                        },
                        {
                          id: 'presentation',
                          label: tct('editor.tabPresentation'),
                          content: (
                            <SettingRow label={tct('editor.width')} help={tct('editor.widthHelp')}>
                              <FieldWidthSelect value={f.width} onChange={(width) => patchField(i, { width })} />
                            </SettingRow>
                          ),
                        },
                      ]}
                    />
                  </FieldCardRow>
                  )}
                  </SortableItem>
                ))}
                </div>
                </SortableContext>
                </DndContext>
                <Button variant="outline" onClick={addField}>
                  <Plus className="h-4 w-4 mr-1.5" /> {t('editor.addField')}
                </Button>
              </div>

              {draft.id && (() => {
                const usage = components.find((c) => c.id === draft.id)?.usage ?? [];
                return usage.length > 0 ? (
                  <p className="rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-600 dark:text-amber-400">
                    {t('editor.propagates', { count: new Set(usage.map((u) => u.contentTypeId)).size })}
                  </p>
                ) : null;
              })()}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDraft(null)}>{t('cancel')}</Button>
            <Button data-save-shortcut onClick={save} disabled={saving}>
              {saving && <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />}
              {draft?.id ? t('editor.save') : t('editor.create')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete */}
      <AlertDialog open={!!deleting} onOpenChange={(o) => { if (!o) setDeleting(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('deleteTitle', { name: deleting?.displayName || deleting?.name || '' })}</AlertDialogTitle>
            <AlertDialogDescription>{t('deleteDescription')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDelete}>{t('delete')}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
