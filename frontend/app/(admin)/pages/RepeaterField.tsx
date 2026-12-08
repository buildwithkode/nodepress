'use client';

import { useId, type ReactNode } from 'react';
import { useFieldArray, useWatch } from 'react-hook-form';
import { DndContext, closestCenter, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { Plus } from 'lucide-react';
import { useTranslations } from 'use-intl';
import { Button } from '@/components/ui/button';
import { SortableItem, useDragSensors } from '@/components/SortableItem';
import { SubFields, type SubField } from './SubFields';
import { ExpandCollapseAll, useOpenRows } from '@/components/OpenRows';
import { CollapsibleRow, rowPreview } from './CollapsibleRow';

interface Props {
  fieldName: string;
  subFields: SubField[];
  control: any;
  register: any;
  errors: any;
  watch?: any;
  /** The field's limits: Add stops at the max, and a short list says how many more it needs. */
  minItems?: number;
  maxItems?: number;
}

/**
 * "3 of 6" and "Add at least 2" for a list with limits; nothing for one without. Once a save has
 * been refused, `error` takes the note's place, in red.
 */
export function ListLimits({ count, minItems, maxItems, error }: { count: number; minItems?: number; maxItems?: number; error?: string }) {
  const t = useTranslations('entryEditor');
  if (minItems === undefined && maxItems === undefined && !error) return null;
  const short = minItems !== undefined && count < minItems;
  return (
    <div className="flex items-center justify-between gap-2 text-xs" data-testid="list-limits">
      <span className={error ? 'text-destructive' : short ? 'text-amber-600 dark:text-amber-400' : 'text-muted-foreground'} role={error ? 'alert' : undefined}>
        {error ?? (short ? t('repeater.atLeast', { min: minItems }) : '')}
      </span>
      {maxItems !== undefined && (
        <span className="tabular-nums text-muted-foreground">{t('repeater.countOfMax', { count, max: maxItems })}</span>
      )}
    </div>
  );
}

function RepeaterRow({ path, index, subFields, control, register, errors, watch, open, onOpenChange, onRemove, appear, dragHandle }: {
  path: string;
  index: number;
  subFields: SubField[];
  control: any;
  register: any;
  errors: any;
  watch?: any;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRemove: () => void;
  appear?: boolean;
  dragHandle?: ReactNode;
}) {
  const t = useTranslations('entryEditor');
  const row = useWatch({ control, name: path });
  return (
    <CollapsibleRow
      path={path}
      open={open}
      onOpenChange={onOpenChange}
      control={control}
      errors={errors}
      className="border-l-orange-400"
      dragHandle={dragHandle}
      title={t('repeater.item', { number: index + 1 })}
      preview={rowPreview(subFields, row)}
      removeLabel={t('repeater.removeItem')}
      onRemove={onRemove}
      appear={appear}
    >
      <SubFields path={path} fields={subFields} control={control} register={register} errors={errors} watch={watch} />
    </CollapsibleRow>
  );
}

export default function RepeaterField({
  fieldName,
  subFields,
  control,
  register,
  errors,
  watch,
  minItems,
  maxItems,
}: Props) {
  const t = useTranslations('entryEditor');
  const { fields, append, remove, move } = useFieldArray({
    control,
    name: fieldName,
    // The same count the server checks: a minimum makes the list mandatory, empty included.
    rules: {
      validate: (rows: unknown[]) => {
        const count = rows?.length ?? 0;
        if (minItems !== undefined && count < minItems) return t('repeater.atLeast', { min: minItems });
        if (maxItems !== undefined && count > maxItems) return t('repeater.full', { max: maxItems });
        return true;
      },
    },
  });
  const listError: string | undefined = fieldName.split('.').reduce((e: any, k) => e?.[k], errors)?.root?.message;
  const rows = useOpenRows(fields.map((f) => f.id));
  const dndId = useId();
  const sensors = useDragSensors();
  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    move(fields.findIndex((f) => f.id === active.id), fields.findIndex((f) => f.id === over.id));
  };

  const full = maxItems !== undefined && fields.length >= maxItems;

  return (
    <div className="space-y-2">
      <ExpandCollapseAll count={fields.length} onChange={rows.setAllOpen} />
      <DndContext id={dndId} sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
      <SortableContext items={fields.map((f) => f.id)} strategy={verticalListSortingStrategy}>
      <div className="space-y-2">
      {fields.map((item, index) => (
        <SortableItem key={item.id} id={item.id}>
        {(dragHandle) => (
        <RepeaterRow
          path={`${fieldName}.${index}`}
          index={index}
          subFields={subFields}
          control={control}
          register={register}
          errors={errors}
          watch={watch}
          open={rows.isOpen(item.id)}
          onOpenChange={(open) => rows.setRowOpen(item.id, open)}
          onRemove={() => remove(index)}
          appear={rows.isNew(item.id)}
          dragHandle={fields.length > 1 ? dragHandle : undefined}
        />
        )}
        </SortableItem>
      ))}
      </div>
      </SortableContext>
      </DndContext>

      {/* A disabled button gets no hover, so its reason sits on the wrapper. */}
      <span className="block" title={full ? t('repeater.full', { max: maxItems }) : undefined}>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="mt-1 w-full border-dashed"
          disabled={full}
          onClick={() => { rows.markAdding(); append({}); }}
        >
          <Plus className="mr-1.5 h-3.5 w-3.5" />
          {t('repeater.addItem')}
        </Button>
      </span>
      <ListLimits count={fields.length} minItems={minItems} maxItems={maxItems} error={listError} />
    </div>
  );
}
