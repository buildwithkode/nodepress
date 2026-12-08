'use client';

import { useId } from 'react';
import { DndContext, closestCenter, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, arrayMove, rectSortingStrategy, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { GripVertical, Trash2 } from 'lucide-react';
import { useTranslations } from 'use-intl';
import { Input } from '@/components/ui/input';
import { MediaPickerModal, type ImageValue } from '@/components/MediaPickerModal';
import { useDragSensors } from '@/components/SortableItem';
import { ListLimits } from '@/app/(admin)/pages/RepeaterField';
import { cn } from '@/lib/utils';

/** A stored value as a list of images: older single values and bare addresses included. */
export function asImageList(value: unknown): ImageValue[] {
  const one = (v: any): ImageValue | null =>
    typeof v === 'string' && v ? { url: v, alt: '' } : v && typeof v === 'object' && typeof v.url === 'string' && v.url ? { url: v.url, alt: v.alt ?? '' } : null;
  if (Array.isArray(value)) return value.map(one).filter((v): v is ImageValue => !!v);
  const single = one(value);
  return single ? [single] : [];
}

function ImageTile({ id, image, index, onAlt, onRemove }: {
  id: string;
  image: ImageValue;
  index: number;
  onAlt: (alt: string) => void;
  onRemove: () => void;
}) {
  const t = useTranslations('entryEditor');
  const tm = useTranslations('media');
  const tc = useTranslations('common');
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id });
  const name = image.url.split('/').pop();
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn('overflow-hidden rounded-lg border border-border/80 bg-muted/20', isDragging && 'relative z-10 shadow-lg')}
      data-testid="multi-image-tile"
    >
      <div className="relative">
        <img src={image.url} alt={image.alt || ''} className="aspect-video w-full border-b border-border/80 bg-black/10 object-cover" />
        <span className="absolute left-1.5 top-1.5 rounded bg-black/60 px-1.5 text-[11px] font-medium tabular-nums text-white">{index + 1}</span>
      </div>
      <div className="space-y-1.5 p-2">
        <div className="flex items-center gap-1">
          <button
            type="button"
            ref={setActivatorNodeRef}
            {...attributes}
            {...listeners}
            aria-label={t('images.dragHint')}
            title={t('images.dragHint')}
            className="shrink-0 cursor-grab touch-none text-muted-foreground/60 hover:text-muted-foreground active:cursor-grabbing"
          >
            <GripVertical className="h-4 w-4" />
          </button>
          <p className="min-w-0 flex-1 truncate text-xs font-medium" title={name}>{name}</p>
          <button
            type="button"
            onClick={onRemove}
            title={tc('remove')}
            aria-label={tc('remove')}
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-destructive/80 transition-colors hover:bg-muted hover:text-destructive"
            data-testid="multi-image-remove"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
        <Input
          value={image.alt}
          onChange={(e) => onAlt(e.target.value)}
          placeholder={tm('picker.altText')}
          aria-label={tm('picker.altText')}
          className="h-7 px-2 text-xs"
        />
      </div>
    </div>
  );
}

/**
 * A multiple image field: the chosen images in order, dragged to reorder, each with its alt text.
 * "Add images" opens the library to pick or upload several at once, up to `maxItems`.
 */
export function MultiImageField({ value, onChange, minItems, maxItems, error }: {
  value: unknown;
  onChange: (images: ImageValue[]) => void;
  minItems?: number;
  maxItems?: number;
  /** Why the last save was refused (too few or too many). */
  error?: string;
}) {
  const t = useTranslations('entryEditor');
  const images = asImageList(value);
  const dndId = useId();
  const sensors = useDragSensors();
  // Tiles are keyed by position and address: the same image may be in the list twice.
  const ids = images.map((img, i) => `${i}:${img.url}`);
  const remaining = maxItems === undefined ? undefined : Math.max(0, maxItems - images.length);

  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    onChange(arrayMove(images, ids.indexOf(String(active.id)), ids.indexOf(String(over.id))));
  };

  return (
    <div className="space-y-2" data-testid="multi-image-field">
      {images.length === 0 ? (
        <p className="text-xs text-muted-foreground">{t('images.empty')}</p>
      ) : (
        <DndContext id={dndId} sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
          <SortableContext items={ids} strategy={rectSortingStrategy}>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
              {images.map((img, i) => (
                <ImageTile
                  key={ids[i]}
                  id={ids[i]}
                  image={img}
                  index={i}
                  onAlt={(alt) => onChange(images.map((x, j) => (j === i ? { ...x, alt } : x)))}
                  onRemove={() => onChange(images.filter((_, j) => j !== i))}
                />
              ))}
            </div>
          </SortableContext>
        </DndContext>
      )}
      <span className="block" title={remaining === 0 ? t('repeater.full', { max: maxItems ?? 0 }) : undefined}>
        <MediaPickerModal
          value={null}
          onChange={() => {}}
          selectMany={{
            remaining,
            disabled: remaining === 0,
            onPick: (picked) => onChange([...images, ...picked].slice(0, maxItems ?? Infinity)),
          }}
        />
      </span>
      <ListLimits count={images.length} minItems={minItems} maxItems={maxItems} error={error} />
    </div>
  );
}
