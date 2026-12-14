'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useFieldArray, Controller, useWatch, useFormState, get } from 'react-hook-form';
import { DndContext, MouseSensor, TouchSensor, closestCenter, useSensor, useSensors, type DragEndEvent, type Modifier } from '@dnd-kit/core';
import { SortableContext, horizontalListSortingStrategy, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS as DndCSS } from '@dnd-kit/utilities';
import { useTranslations } from 'use-intl';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Blocks, ChevronLeft, ChevronRight, LayoutList, PanelTop, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { SortableItem, useDragSensors } from '@/components/SortableItem';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { SubFields, type SubField } from './SubFields';
import { ExpandCollapseAll, OPEN_ROW_EVENT, useOpenRows } from '@/components/OpenRows';
import { CollapsibleRow, rowPreview } from './CollapsibleRow';

/** Mirrors SECTION_KEY_RE in backend/src/common/section-keys.ts. */
const SECTION_KEY_RE = /^[a-z][a-z0-9_]{0,63}$/;
/** What an editor types, as a key: `Footer Magic` → `footer_magic`. */
const toSectionKey = (v: string) => v.trim().toLowerCase().replace(/[\s-]+/g, '_');

interface Layout {
  name: string;
  label?: string;
  fields: SubField[];
}

interface Props {
  fieldName: string;
  layouts: Layout[];
  control: any;
  register: any;
  errors: any;
  watch: any;
}

/** How a flexible field's sections are shown: a folding list, or tabs with one section at a time. */
type SectionView = 'list' | 'tabs';
const VIEW_KEY = 'np_flexible_view';

/** The editor's choice of list or tabs, the same for every flexible field, kept in the browser. */
function useSectionView(): [SectionView, (v: SectionView) => void] {
  const [view, setView] = useState<SectionView>('list');
  useEffect(() => {
    try { if (localStorage.getItem(VIEW_KEY) === 'tabs') setView('tabs'); } catch { /* storage blocked */ }
  }, []);
  return [view, (v) => {
    setView(v);
    try { localStorage.setItem(VIEW_KEY, v); } catch { /* storage blocked */ }
  }];
}

interface ItemProps {
  index: number;
  fieldName: string;
  layouts: Layout[];
  control: any;
  register: any;
  errors: any;
  watch: any;
}

/** A section's label: its layout's label or name. */
const layoutLabel = (layouts: Layout[], name: string | undefined) => {
  const layout = layouts.find((l) => l.name === name);
  return layout?.label || layout?.name || '';
};

// Individual flexible block item, in the folding list
function FlexibleItem({
  onRemove,
  appear,
  dragHandle,
  open,
  onOpenChange,
  ...item
}: ItemProps & {
  onRemove: () => void;
  appear?: boolean;
  dragHandle?: ReactNode;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations('entryEditor');
  const { index, fieldName, layouts, control } = item;
  const selectedLayoutName: string = useWatch({ control, name: `${fieldName}.${index}._layout` }) || '';
  const layout = layouts.find((l) => l.name === selectedLayoutName);
  const row = useWatch({ control, name: `${fieldName}.${index}` });

  return (
    <CollapsibleRow
      path={`${fieldName}.${index}`}
      open={open}
      onOpenChange={onOpenChange}
      control={control}
      errors={item.errors}
      className="border-l-pink-500"
      dragHandle={dragHandle}
      title={<>
        <Badge variant="outline" className="border-pink-300 text-xs text-pink-600">{index + 1}</Badge>
        {layout?.label || layout?.name || t('flexible.selectLayout')}
      </>}
      preview={rowPreview(layout?.fields, row)}
      removeLabel={t('flexible.removeBlock')}
      onRemove={onRemove}
      appear={appear}
    >
      <FlexibleItemBody {...item} />
    </CollapsibleRow>
  );
}

/** A section's contents: its layout (component), section key and fields. */
function FlexibleItemBody({ index, fieldName, layouts, control, register, errors, watch }: ItemProps) {
  const t = useTranslations('entryEditor');
  const layoutKey = `${fieldName}.${index}._layout`;
  const sectionKeyName = `${fieldName}.${index}._key`;
  const sectionKeyError = errors?.[fieldName]?.[index]?._key?.message as string | undefined;
  const selectedLayoutName: string = useWatch({ control, name: layoutKey }) || '';
  const layout = layouts.find((l) => l.name === selectedLayoutName);
  // A layout used more than once in this field needs a key on each of its sections.
  const items: any[] = useWatch({ control, name: fieldName }) ?? [];
  const sameLayout = items.filter((it) => it?._layout && it._layout === selectedLayoutName).length;
  const keyRequired = sameLayout > 1;
  const currentKey: string = items[index]?._key ?? '';

  return (
    <>
      {/* Component: which layout this section uses, set apart from the content fields below */}
      <div className="mb-4 rounded-md border border-pink-500/30 bg-pink-500/[0.06] p-3 dark:bg-pink-500/[0.08]">
        <Label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-pink-600 dark:text-pink-400">
          <Blocks className="h-3.5 w-3.5" aria-hidden="true" />
          {t('flexible.sectionType')}
        </Label>
        <Controller
          control={control}
          name={layoutKey}
          rules={{ required: true }}
          render={({ field }) => (
            <Select value={field.value || ''} onValueChange={field.onChange}>
              <SelectTrigger className="w-full border-pink-500/40 bg-background font-medium focus-visible:ring-pink-500/30">
                <SelectValue placeholder={t('flexible.chooseLayout')} />
              </SelectTrigger>
              <SelectContent>
                {layouts.map((l) => (
                  <SelectItem key={l.name} value={l.name}>
                    {l.label || l.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        />

        {/* Section key: site code reads the section as <field>_by_key.<key> (or by its layout name when used once) */}
        <div className="mt-3">
          <Label className="mb-1 block text-xs text-muted-foreground">
            {keyRequired ? <>{t('flexible.sectionKeyRequiredLabel')} <span className="text-destructive">*</span></> : t('flexible.sectionKey')}
          </Label>
          <Controller
            control={control}
            name={sectionKeyName}
            rules={{
              validate: (v: unknown, values: any) => {
                const key = typeof v === 'string' ? v : '';
                const all: unknown[] = values?.[fieldName] ?? [];
                const layoutName = (all[index] as any)?._layout;
                if (!key) {
                  const repeats = all.filter((it: any) => it && it._layout === layoutName).length > 1;
                  return repeats ? t('flexible.sectionKeyRequired', { layout: layouts.find((l) => l.name === layoutName)?.label || layoutName }) : true;
                }
                if (!SECTION_KEY_RE.test(key)) return t('flexible.sectionKeyInvalid');
                const same = all.filter((it: any) => it && it._key === key).length;
                return same > 1 ? t('flexible.sectionKeyDuplicate', { key }) : true;
              },
            }}
            render={({ field }) => (
              <Input
                value={field.value ?? ''}
                onChange={(e) => field.onChange(e.target.value)}
                onBlur={() => { field.onChange(toSectionKey(field.value ?? '')); field.onBlur(); }}
                placeholder={t('flexible.sectionKeyPlaceholder')}
                aria-invalid={!!sectionKeyError}
                className="h-8 bg-background font-mono text-xs"
              />
            )}
          />
          {sectionKeyError
            ? <p className="mt-1 text-xs text-destructive">{sectionKeyError}</p>
            : <p className="mt-1 text-xs text-muted-foreground">
                {currentKey || keyRequired || !selectedLayoutName
                  ? t('flexible.sectionKeyHint', { field: fieldName })
                  : t('flexible.sectionKeyLayoutHint', { field: fieldName, layout: selectedLayoutName })}
              </p>}
        </div>
      </div>

      {/* Render selected layout's fields */}
      {layout && (
        <div className="border-t pt-3">
          <SubFields path={`${fieldName}.${index}`} fields={layout.fields} control={control} register={register} errors={errors} watch={watch} />
        </div>
      )}
    </>
  );
}

/**
 * One section in the tab view. Every section stays mounted (hidden ones with `hidden`), because
 * React Hook Form skips validation of unmounted inputs. The live preview's click-to-edit opens it.
 */
function FlexibleTabPanel({ active, onActivate, count, onMove, onRemove, ...item }: ItemProps & {
  active: boolean;
  onActivate: () => void;
  count: number;
  onMove: (to: number) => void;
  onRemove: () => void;
}) {
  const t = useTranslations('entryEditor');
  const { index, fieldName, layouts, control } = item;
  const panelRef = useRef<HTMLDivElement>(null);
  const row = useWatch({ control, name: `${fieldName}.${index}` });
  const layout = layouts.find((l) => l.name === row?._layout);
  const preview = rowPreview(layout?.fields, row);

  const onActivateRef = useRef(onActivate);
  onActivateRef.current = onActivate;
  useEffect(() => {
    const el = panelRef.current;
    if (!el) return;
    const open = () => onActivateRef.current();
    el.addEventListener(OPEN_ROW_EVENT, open);
    return () => el.removeEventListener(OPEN_ROW_EVENT, open);
  }, []);

  return (
    <div ref={panelRef} data-np-row={`${fieldName}.${index}`} hidden={!active} role="tabpanel"
      id={`${fieldName}-panel-${index}`} aria-labelledby={`${fieldName}-tab-${index}`}
      className="rounded-md border border-l-4 border-l-pink-500 bg-muted/30 p-3" data-testid="flexible-tab-panel">
      <div className="mb-3 flex items-center gap-2">
        <Badge variant="outline" className="border-pink-300 text-xs text-pink-600">{index + 1}</Badge>
        <span className="shrink-0 text-sm font-medium">{layout?.label || layout?.name || t('flexible.selectLayout')}</span>
        {preview && <span className="min-w-0 truncate text-xs text-muted-foreground/80">· {preview}</span>}
        <div className="ml-auto flex shrink-0 items-center gap-0.5">
          <Button type="button" variant="ghost" size="icon-xs" disabled={index === 0} onClick={() => onMove(index - 1)}
            title={t('flexible.moveEarlier')} aria-label={t('flexible.moveEarlier')} data-testid="flexible-move-earlier">
            <ChevronLeft className="h-3.5 w-3.5" />
          </Button>
          <Button type="button" variant="ghost" size="icon-xs" disabled={index === count - 1} onClick={() => onMove(index + 1)}
            title={t('flexible.moveLater')} aria-label={t('flexible.moveLater')} data-testid="flexible-move-later">
            <ChevronRight className="h-3.5 w-3.5" />
          </Button>
          <Button type="button" variant="ghost" size="icon-xs" onClick={onRemove}
            className="text-destructive hover:bg-destructive/10 hover:text-destructive"
            title={t('flexible.removeBlock')} aria-label={t('flexible.removeBlock')}>
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>
      <FlexibleItemBody {...item} />
    </div>
  );
}

/** Tabs drag sideways only. */
const sidewaysOnly: Modifier = ({ transform }) => ({ ...transform, y: 0 });

/**
 * Dragging the tab row with the mouse scrolls it, as a swipe does on touch screens. A drag that
 * scrolled isn't a click. Stands aside once a held tab has been picked up to reorder.
 */
function dragToScroll(e: React.MouseEvent, row: HTMLElement | null, reordering: React.RefObject<boolean>) {
  if (!row || e.button !== 0 || row.scrollWidth <= row.clientWidth) return;
  const startX = e.clientX;
  const startScroll = row.scrollLeft;
  let scrolled = false;
  const onMove = (ev: MouseEvent) => {
    if (reordering.current) return;
    const dx = ev.clientX - startX;
    if (!scrolled && Math.abs(dx) < 5) return;
    scrolled = true;
    row.style.cursor = 'grabbing';
    row.scrollLeft = startScroll - dx;
  };
  const onUp = () => {
    window.removeEventListener('mousemove', onMove);
    window.removeEventListener('mouseup', onUp);
    row.style.cursor = '';
    if (!scrolled) return;
    const swallow = (ev: MouseEvent) => { ev.stopPropagation(); ev.preventDefault(); };
    row.addEventListener('click', swallow, { capture: true, once: true });
    setTimeout(() => row.removeEventListener('click', swallow, { capture: true }), 0);
  };
  window.addEventListener('mousemove', onMove);
  window.addEventListener('mouseup', onUp);
}

/** Whether a sideways-scrolling row has more to show on its left and right. */
function useScrollEdges(ref: React.RefObject<HTMLDivElement | null>, deps: unknown[]) {
  const [edges, setEdges] = useState({ left: false, right: false });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => setEdges({ left: el.scrollLeft > 1, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 1 });
    update();
    el.addEventListener('scroll', update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => { el.removeEventListener('scroll', update); observer.disconnect(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return edges;
}

/**
 * A section's tab, which can be dragged to reorder the sections. Mouse and touch only: Enter and
 * Space open the tab (the open section's arrows move it by keyboard). A small move is still a click.
 */
function SortableTab({ id, number, label, title, selected, error, onSelect, fieldName, index, draggable }: {
  id: string; number: number; label: string; title: string; selected: boolean; error: boolean;
  onSelect: () => void; fieldName: string; index: number; draggable: boolean;
}) {
  const t = useTranslations('entryEditor');
  const { listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id, disabled: !draggable });
  return (
    <button ref={setNodeRef} {...listeners} type="button" role="tab" id={`${fieldName}-tab-${index}`} aria-selected={selected}
      aria-controls={`${fieldName}-panel-${index}`} onClick={onSelect}
      title={draggable ? `${title}\n${t('flexible.dragTab')}` : title}
      style={{ transform: DndCSS.Translate.toString(transform), transition }}
      className={cn('flex max-w-[16rem] shrink-0 touch-manipulation items-center gap-1.5 whitespace-nowrap border-b-2 px-0.5 py-2 text-sm transition-colors',
        isDragging && 'cursor-grabbing',
        isDragging && 'relative z-10 bg-background opacity-90 shadow-sm',
        selected ? 'border-foreground font-medium text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground',
        error && 'text-destructive hover:text-destructive', error && selected && 'border-destructive')}
      data-testid="flexible-tab">
      <span className={cn('text-xs tabular-nums', selected ? 'text-foreground/60' : 'text-muted-foreground/70')}>{number}</span>
      <span className="truncate">{label}</span>
      {error && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-destructive" aria-hidden="true" />}
    </button>
  );
}

export default function FlexibleField({
  fieldName,
  layouts,
  control,
  register,
  errors,
  watch,
}: Props) {
  const t = useTranslations('entryEditor');
  const { fields, append, remove, move } = useFieldArray({ control, name: fieldName });
  const rows = useOpenRows(fields.map((f) => f.id));
  // The tab shown, by row id (stable while sections move); the first one when unset or removed.
  const [activeId, setActiveId] = useState<string>('');
  const dndId = useId();
  const sensors = useDragSensors();
  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    // Keep the open tab open where it lands (with no choice yet, the first tab was the open one).
    setActiveId((current) => current || fields[0]?.id || '');
    move(fields.findIndex((f) => f.id === active.id), fields.findIndex((f) => f.id === over.id));
  };

  const tabDndId = useId();
  // A quick drag scrolls the tab row; pressing a tab for a moment picks it up to reorder.
  const HOLD = { activationConstraint: { delay: 250, tolerance: 5 } };
  const tabSensors = useSensors(useSensor(MouseSensor, HOLD), useSensor(TouchSensor, HOLD));
  const reorderingRef = useRef(false);
  const [view, setView] = useSectionView();
  const tabRowRef = useRef<HTMLDivElement>(null);
  const tabs = view === 'tabs' && fields.length > 1;
  const items: any[] = useWatch({ control, name: fieldName }) ?? [];
  const { submitCount } = useFormState({ control });
  const activeIndex = Math.max(0, fields.findIndex((f) => f.id === activeId));
  const hasError = (i: number) => !!get(errors, `${fieldName}.${i}`);
  const edges = useScrollEdges(tabRowRef, [tabs, fields.length]);
  const scrollTabs = (direction: 1 | -1) => {
    const el = tabRowRef.current;
    el?.scrollBy({ left: direction * el.clientWidth * 0.7, behavior: 'smooth' });
  };
  // The open tab is always in view, also after it moves or a section is added.
  useEffect(() => {
    if (!tabs) return;
    const tab = tabRowRef.current?.querySelectorAll<HTMLElement>('[role="tab"]')[activeIndex];
    if (!tab) return;
    const row = tabRowRef.current!;
    const left = tab.offsetLeft - row.offsetLeft;
    if (left < row.scrollLeft) row.scrollTo({ left: left - 24, behavior: 'smooth' });
    else if (left + tab.offsetWidth > row.scrollLeft + row.clientWidth) row.scrollTo({ left: left + tab.offsetWidth - row.clientWidth + 24, behavior: 'smooth' });
  }, [tabs, activeIndex, fields.length]);

  // A section the editor adds opens in its own tab.
  const addingRef = useRef(false);
  const lastId = fields[fields.length - 1]?.id;
  useEffect(() => {
    if (addingRef.current && lastId) { addingRef.current = false; setActiveId(lastId); }
  }, [lastId]);

  // A failed save shows the first section with an error, unless the open one has one.
  useEffect(() => {
    if (!tabs || submitCount === 0 || hasError(activeIndex)) return;
    const first = fields.findIndex((_, i) => hasError(i));
    if (first < 0) return;
    setActiveId(fields[first].id);
    setTimeout(() => {
      document.querySelector<HTMLElement>(`#${CSS.escape(`${fieldName}-panel-${first}`)} p.text-destructive, #${CSS.escape(`${fieldName}-panel-${first}`)} [aria-invalid="true"]`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 50);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [submitCount]);

  const moveSection = (from: number, to: number) => {
    if (to < 0 || to >= fields.length) return;
    move(from, to);
  };
  const removeSection = (index: number) => {
    // Show the neighbour: the next section, or the previous one when this was the last.
    const neighbour = fields[index + 1] ?? fields[index - 1];
    setActiveId(neighbour?.id ?? '');
    remove(index);
  };

  return (
    <div className="space-y-2">
      {fields.length > 1 && (
        <div className="flex items-center justify-end gap-2">
          {!tabs && <ExpandCollapseAll count={fields.length} onChange={rows.setAllOpen} />}
          <div className="inline-flex rounded-md border p-0.5" role="group" aria-label={t('flexible.viewLabel')}>
            {([['list', LayoutList, t('flexible.viewList')], ['tabs', PanelTop, t('flexible.viewTabs')]] as const).map(([v, Icon, label]) => (
              <button key={v} type="button" onClick={() => setView(v)} aria-pressed={view === v}
                className={cn('flex h-6 items-center gap-1 rounded px-2 text-xs transition-colors',
                  view === v ? 'bg-muted font-medium text-foreground' : 'text-muted-foreground hover:text-foreground')}
                data-testid={`flexible-view-${v}`}>
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            ))}
          </div>
        </div>
      )}

      {tabs ? (
        <>
          {/* One tab per section, wrapping onto more lines: no scrolling past the others. */}
          <div className="relative">
          <DndContext id={tabDndId} sensors={tabSensors} collisionDetection={closestCenter} modifiers={[sidewaysOnly]}
            onDragStart={() => { reorderingRef.current = true; }}
            onDragCancel={() => { reorderingRef.current = false; }}
            onDragEnd={(e) => { reorderingRef.current = false; handleDragEnd(e); }}>
          <SortableContext items={fields.map((f) => f.id)} strategy={horizontalListSortingStrategy}>
          {/* One row that scrolls sideways; dragging a tab near either edge scrolls it too. */}
          <div ref={tabRowRef} role="tablist" aria-label={t('flexible.viewTabs')} onMouseDown={(e) => dragToScroll(e, tabRowRef.current, reorderingRef)}
            className="flex select-none gap-x-5 overflow-x-auto overscroll-x-contain px-0.5 shadow-[inset_0_-1px_0_hsl(var(--border))] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            data-testid="flexible-tabs">
            {fields.map((item, index) => {
              const label = layoutLabel(layouts, items[index]?._layout) || t('flexible.selectLayout');
              return (
                <SortableTab key={item.id} id={item.id} number={index + 1} label={label}
                  title={rowPreview(layouts.find((l) => l.name === items[index]?._layout)?.fields, items[index]) || label}
                  selected={index === activeIndex} error={hasError(index)} onSelect={() => setActiveId(item.id)}
                  fieldName={fieldName} index={index} draggable={fields.length > 1} />
              );
            })}
          </div>
          </SortableContext>
          </DndContext>
          {([['left', -1, ChevronLeft, t('flexible.scrollTabsBack')], ['right', 1, ChevronRight, t('flexible.scrollTabsOn')]] as const).map(([side, direction, Icon, label]) => edges[side] && (
            <button key={side} type="button" onClick={() => scrollTabs(direction)} aria-label={label} title={label} tabIndex={-1}
              className={cn('absolute top-0 bottom-px z-20 flex w-9 items-center text-muted-foreground hover:text-foreground',
                side === 'left' ? 'left-0 justify-start bg-gradient-to-r' : 'right-0 justify-end bg-gradient-to-l',
                'from-background via-background/90 to-transparent')}
              data-testid={`flexible-tabs-${side}`}>
              <Icon className="h-4 w-4" />
            </button>
          ))}
          </div>
          {fields.map((item, index) => (
            <FlexibleTabPanel
              key={item.id}
              index={index}
              fieldName={fieldName}
              layouts={layouts}
              control={control}
              register={register}
              errors={errors}
              watch={watch}
              active={index === activeIndex}
              onActivate={() => setActiveId(item.id)}
              count={fields.length}
              onMove={(to) => moveSection(index, to)}
              onRemove={() => removeSection(index)}
            />
          ))}
        </>
      ) : (
      <DndContext id={dndId} sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
      <SortableContext items={fields.map((f) => f.id)} strategy={verticalListSortingStrategy}>
      <div className="space-y-2">
      {fields.map((item, index) => (
        <SortableItem key={item.id} id={item.id}>
        {(dragHandle) => (
        <FlexibleItem
          index={index}
          fieldName={fieldName}
          layouts={layouts}
          control={control}
          register={register}
          errors={errors}
          watch={watch}
          onRemove={() => remove(index)}
          appear={rows.isNew(item.id)}
          dragHandle={fields.length > 1 ? dragHandle : undefined}
          open={rows.isOpen(item.id)}
          onOpenChange={(open) => rows.setRowOpen(item.id, open)}
        />
        )}
        </SortableItem>
      ))}
      </div>
      </SortableContext>
      </DndContext>
      )}

      {/* Add block selector */}
      <div className="mt-1">
        <Select
          value=""
          onValueChange={(val) => {
            if (val) { rows.markAdding(); addingRef.current = true; append({ _layout: val }); }
          }}
        >
          <SelectTrigger className="w-full border-dashed text-muted-foreground">
            <SelectValue placeholder={t('flexible.addBlock')} />
          </SelectTrigger>
          <SelectContent>
            {layouts.map((l) => (
              <SelectItem key={l.name} value={l.name}>
                + {l.label || l.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  );
}
