'use client';

import { useId, useRef, useState, type ReactNode } from 'react';
import { DndContext, closestCenter, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, arrayMove, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { useTranslations } from 'use-intl';
import { ChevronRight, Plus, Trash2 } from 'lucide-react';
import { FoldPanel } from '@/components/FoldPanel';
import { AnimatedRow } from '@/components/AnimatedRow';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SubFieldChoiceList } from '@/components/ChoiceListField';
import { ImageFieldOptions, ItemLimits } from '@/components/ItemLimits';
import { ComponentSubFields } from '@/components/ComponentFieldControls';
import { FieldWidthSelect } from '@/components/FieldWidth';
import { SortableItem, useDragSensors } from '@/components/SortableItem';
import { cn, humanizeName } from '@/lib/utils';
import { nameFromLabel, toFieldKey } from '@/lib/field-keys';
import { FieldLabelNameInputs } from '@/components/FieldLabelNameInputs';

/** Mirrors MAX_NESTING in backend/src/fields/schema.validator.ts. */
export const MAX_NESTING = 3;

const FIELD_TYPES = [
  'text', 'textarea', 'richtext', 'number', 'boolean', 'select', 'image', 'color', 'link',
  'date', 'datetime', 'json', 'relation', 'repeater', 'flexible', 'group',
];
const CONTAINERS = new Set(['repeater', 'flexible', 'group']);

export interface NestedField { name: string; type: string; options?: any; [key: string]: any }
export interface NestedLayout { name: string; label: string; fields: NestedField[]; component?: string; [key: string]: any }

const blankField = (): NestedField => ({ name: '', type: 'text' });

/**
 * A sub-field's name follows its label while it's new and nobody has typed a
 * name (`_named`). Saved sub-fields (`_key`) keep their name. Neither flag is saved.
 */
const followsLabel = (f: NestedField) => !f._key && !f._named;

/** Options a field starts with when its type is picked. */
export function defaultOptionsFor(type: string): any {
  if (type === 'repeater' || type === 'group') return { subFields: [blankField()] };
  if (type === 'flexible') return { layouts: [{ name: 'section', label: 'Section', fields: [blankField()] }] };
  if (type === 'relation') return { relatedContentType: '', cardinality: 'one' };
  return undefined;
}

/** Keys used by more than one named item — the server refuses them, so the editor flags them as they happen. */
function repeatedKeys(names: string[]): Set<string> {
  const seen = new Set<string>();
  const dupes = new Set<string>();
  for (const key of names.map(toFieldKey).filter(Boolean)) {
    if (seen.has(key)) dupes.add(key);
    seen.add(key);
  }
  return dupes;
}

const BORDER: Record<string, string> = { repeater: 'border-orange-400', group: 'border-violet-400', flexible: 'border-pink-400' };

function TypeSelect({ value, onChange, depth }: { value: string; onChange: (v: string) => void; depth: number }) {
  const t = useTranslations('contentTypes');
  // A field `depth` containers down can itself be a container only while under the limit.
  const types = depth < MAX_NESTING ? FIELD_TYPES : FIELD_TYPES.filter((v) => !CONTAINERS.has(v));
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className="w-32"><SelectValue /></SelectTrigger>
      <SelectContent>
        {types.map((v) => <SelectItem key={v} value={v}>{t(`fieldTypes.${v}`)}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

/**
 * The fields of a repeater or group (or of a flexible layout), any of which
 * may be a repeater, group or flexible field again — up to MAX_NESTING levels.
 * `depth` is how many containers these fields are inside.
 */
export function NestedFields({ fields, onChange, depth, kind = 'group', bordered = true, options, onOptionsChange }: {
  fields: NestedField[];
  onChange: (fields: NestedField[]) => void;
  depth: number;
  kind?: 'repeater' | 'group' | 'layout';
  bordered?: boolean;
  /** A repeater's options and their setter: its Min / Max items sit on the Sub Fields line. */
  options?: any;
  onOptionsChange?: (options: any) => void;
}) {
  const t = useTranslations('contentTypes');
  const set = (i: number, patch: Partial<NestedField>) => onChange(fields.map((f, idx) => (idx === i ? { ...f, ...patch } : f)));
  const setType = (i: number, type: string) => {
    const { options: _o, ...rest } = fields[i];
    const options = defaultOptionsFor(type);
    onChange(fields.map((f, idx) => (idx === i ? { ...rest, type, ...(options ? { options } : {}) } : f)));
  };
  const dupes = repeatedKeys(fields.map((f) => f.name));

  return (
    <div className={cn(bordered && 'border-l-2 pl-3', bordered && BORDER[kind === 'layout' ? 'flexible' : kind], 'space-y-2')}>
      {kind !== 'layout' && (
        <div className="flex flex-wrap items-start justify-between gap-2">
          <p className="text-xs font-medium text-muted-foreground">{kind === 'repeater' ? t('editor.subFields') : t('editor.fields')}</p>
          {kind === 'repeater' && onOptionsChange && (
            <ItemLimits options={options} onChange={onOptionsChange} label={t('editor.items')} hint={t('editor.itemLimitsHint')} />
          )}
        </div>
      )}
      {fields.map((sf, i) => (
        <div key={i} className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <FieldLabelNameInputs
              compact
              label={sf.label ?? ''}
              onLabelChange={(label) => set(i, followsLabel(sf) ? { label, name: nameFromLabel(label) } : { label })}
              name={followsLabel(sf) ? undefined : sf.name}
              onNameChange={(name) => set(i, !name && !sf._key ? { name: nameFromLabel(sf.label ?? ''), _named: false } : { name, _named: true })}
              fieldKey={toFieldKey(sf.name)}
              duplicate={dupes.has(toFieldKey(sf.name))}
              labelPlaceholder={sf.name ? humanizeName(sf.name) : undefined}
              className="min-w-64"
            />
            {sf.options?.component
              ? <span className="w-32 text-xs text-muted-foreground">{t(`fieldTypes.${sf.type}`)}</span>
              : <TypeSelect value={sf.type} onChange={(v) => setType(i, v)} depth={depth} />}
            {sf.type === 'select' && <SubFieldChoiceList options={sf.options} onChange={(o) => set(i, { options: o })} />}
            {sf.type === 'image' && <ImageFieldOptions part="toggle" options={sf.options} onChange={(o) => set(i, { options: o })} />}
            <FieldWidthSelect value={sf.width} onChange={(width) => set(i, { width })} />
            <Button
              variant="ghost"
              size="icon-xs"
              className="text-destructive hover:text-destructive hover:bg-destructive/10 shrink-0"
              disabled={fields.length === 1}
              onClick={() => onChange(fields.filter((_, idx) => idx !== i))}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </div>
          {sf.type === 'image' && <ImageFieldOptions part="limits" options={sf.options} onChange={(o) => set(i, { options: o })} className="pl-1" />}
          {dupes.has(toFieldKey(sf.name)) && (
            <p className="text-xs text-destructive px-0.5">{t('editor.duplicateKey', { key: toFieldKey(sf.name) })}</p>
          )}
          {(sf.type === 'repeater' || sf.type === 'group') && sf.options?.component && (
            <ComponentSubFields component={sf.options.component} subFields={sf.options.subFields ?? []} className="pl-4" />
          )}
          {(sf.type === 'repeater' || sf.type === 'group') && !sf.options?.component && (
            <div className="pl-4">
              <NestedFields
                kind={sf.type}
                fields={sf.options?.subFields ?? []}
                depth={depth + 1}
                onChange={(subFields) => set(i, { options: { ...sf.options, subFields } })}
                options={sf.options}
                onOptionsChange={(o) => set(i, { options: o })}
              />
            </div>
          )}
          {sf.type === 'flexible' && (
            <div className="pl-4">
              <NestedLayouts
                layouts={sf.options?.layouts ?? []}
                depth={depth + 1}
                onChange={(layouts) => set(i, { options: { ...sf.options, layouts } })}
              />
            </div>
          )}
        </div>
      ))}
      <Button variant="outline" onClick={() => onChange([...fields, blankField()])}>
        <Plus className="h-4 w-4 mr-1.5" /> {kind === 'repeater' ? t('editor.addSubField') : t('editor.addField')}
      </Button>
    </div>
  );
}

/**
 * The layouts of a flexible field. `depth` is how many containers the layouts'
 * fields are inside (1 for a top-level flexible field). Component layouts are
 * shown read-only — they are edited on /components.
 */
export function NestedLayouts({ layouts, onChange, depth, actions }: {
  layouts: NestedLayout[];
  onChange: (layouts: NestedLayout[]) => void;
  depth: number;
  /** Extra buttons next to "Add layout" (e.g. add a component layout). */
  actions?: ReactNode;
}) {
  const t = useTranslations('contentTypes');
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const set = (i: number, patch: Partial<NestedLayout>) => onChange(layouts.map((l, idx) => (idx === i ? { ...l, ...patch } : l)));
  const dupes = repeatedKeys(layouts.map((l) => l.name));

  // Row ids for this editor only, so a moved row keeps its state; they never reach the schema.
  const dndId = useId();
  const nextId = useRef(0);
  const ids = useRef<string[]>([]);
  while (ids.current.length < layouts.length) ids.current.push(`layout-${nextId.current++}`);
  ids.current.length = layouts.length;
  // Layouts the editor adds after this point slide in; those it loaded with don't.
  const loaded = useRef(nextId.current);
  const isNew = (id: string) => Number(id.slice('layout-'.length)) >= loaded.current;

  const sensors = useDragSensors();
  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const from = ids.current.indexOf(String(active.id));
    const to = ids.current.indexOf(String(over.id));
    ids.current = arrayMove(ids.current, from, to);
    onChange(arrayMove(layouts, from, to));
  };
  // By id once it has slid out: its index may have changed by then.
  const layoutsRef = useRef(layouts);
  layoutsRef.current = layouts;
  const removeLayoutId = (id: string) => {
    const i = ids.current.indexOf(id);
    if (i < 0) return;
    ids.current = ids.current.filter((_, idx) => idx !== i);
    onChange(layoutsRef.current.filter((_, idx) => idx !== i));
  };

  return (
    <div className="border-l-2 border-pink-400 pl-3 space-y-2">
      <p className="text-xs font-medium text-muted-foreground">{t('editor.layouts')}</p>
      <DndContext id={dndId} sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
      <SortableContext items={[...ids.current]} strategy={verticalListSortingStrategy}>
      {layouts.map((layout, li) => {
        const id = ids.current[li];
        const isOpen = open[id] ?? false;
        return (
          <SortableItem key={id} id={id}>
          {(handle) => (
          <AnimatedRow appear={isNew(id)}>
          {(leave) => (
          <div className="rounded border bg-background overflow-hidden">
            <div className="flex flex-wrap items-center gap-2 px-2 py-1.5 bg-muted/50">
              {layouts.length > 1 && handle}
              <Button type="button" variant="ghost" size="icon-sm" onClick={() => setOpen((p) => ({ ...p, [id]: !isOpen }))} className="shrink-0 h-6 w-6">
                <ChevronRight className={cn('h-3.5 w-3.5 transition-transform duration-200', isOpen && 'rotate-90')} />
              </Button>
              <Input
                placeholder={t('editor.layoutNamePlaceholder')}
                value={layout.name}
                onChange={(e) => set(li, { name: e.target.value })}
                aria-invalid={dupes.has(toFieldKey(layout.name))}
                className="w-32"
              />
              <Input
                placeholder={t('editor.layoutLabelPlaceholder')}
                value={layout.label}
                onChange={(e) => set(li, { label: e.target.value })}
                className="min-w-32 flex-1"
              />
              <Button
                variant="ghost"
                size="icon-xs"
                className="text-destructive hover:text-destructive hover:bg-destructive/10 shrink-0"
                disabled={layouts.length === 1}
                onClick={() => leave(() => removeLayoutId(id))}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </div>
            {dupes.has(toFieldKey(layout.name)) && (
              <p className="px-3 py-1.5 border-t text-xs text-destructive">{t('editor.duplicateLayout', { name: toFieldKey(layout.name) })}</p>
            )}
            <FoldPanel open={isOpen} lazy>
              {layout.component ? (
                <ComponentSubFields component={layout.component} subFields={layout.fields} className="px-3 py-2 border-t" />
              ) : (
                <div className="px-3 py-2 border-t">
                  <NestedFields kind="layout" bordered={false} fields={layout.fields} depth={depth} onChange={(fields) => set(li, { fields })} />
                </div>
              )}
            </FoldPanel>
          </div>
          )}
          </AnimatedRow>
          )}
          </SortableItem>
        );
      })}
      </SortableContext>
      </DndContext>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" onClick={() => onChange([...layouts, { name: '', label: '', fields: [blankField()] }])}>
          <Plus className="h-4 w-4 mr-1.5" /> {t('editor.addLayout')}
        </Button>
        {actions}
      </div>
    </div>
  );
}
