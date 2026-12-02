'use client';

import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { GripVertical } from 'lucide-react';
import { TableCell } from '@/components/ui/table';
import { cn } from '@/lib/utils';

/**
 * A click handler for a whole table row that opens the item. Clicks on the row's own controls
 * (buttons, links, inputs, menus, dialogs, cells marked data-row-click="ignore") and text
 * selections don't count. Menus and dialogs are portaled: React still bubbles their clicks to the
 * row, but the DOM row doesn't contain them.
 */
export function rowClick(onClick: () => void) {
  return (e: React.MouseEvent<HTMLElement>) => {
    const target = e.target as Element;
    if (!e.currentTarget.contains(target)) return;
    if (target.closest('button, a, input, select, textarea, label, [role="menuitem"], [role="checkbox"], [data-row-click="ignore"]')) return;
    if (window.getSelection()?.toString()) return;
    onClick();
  };
}

/**
 * A table row with a Sr. No. cell and a drag handle, for a list inside DndContext + SortableContext.
 * Keep it from dragging (canDrag) when the rows on screen aren't the whole list, like search results.
 */
export function SortableTableRow({ id, number, canDrag, handleLabel, numberCellClassName, className, leading, onClick, children }: {
  id: number;
  number: number;
  canDrag: boolean;
  handleLabel: string;
  numberCellClassName?: string;
  /** Extra row classes, e.g. a selected row's background */
  className?: string;
  /** Cells before the Sr. No. cell, e.g. a selection checkbox */
  leading?: React.ReactNode;
  /** Clicking the row itself. Clicks on its own controls (buttons, links, inputs, menus, dialogs) and text selections don't count. */
  onClick?: () => void;
  children: React.ReactNode;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id, disabled: !canDrag });
  return (
    <tr
      ref={setNodeRef}
      data-slot="table-row"
      onClick={onClick && rowClick(onClick)}
      className={cn('border-b border-border hover:bg-muted/20 transition-colors', onClick && 'cursor-pointer', className, isDragging && 'relative z-10 bg-muted')}
      // Up and down only, without stretching the row to the height of the one it passes.
      style={{ transform: CSS.Translate.toString(transform && { ...transform, x: 0 }), transition }}
    >
      {leading}
      <TableCell className={cn('align-top py-3 whitespace-nowrap', numberCellClassName)}>
        <div className="flex items-center gap-1.5">
          {canDrag && (
            <button
              type="button"
              ref={setActivatorNodeRef}
              {...attributes}
              {...listeners}
              aria-label={handleLabel}
              onClick={(e) => e.stopPropagation()}
              title={handleLabel}
              className="cursor-grab active:cursor-grabbing touch-none text-muted-foreground/60 hover:text-muted-foreground"
            >
              <GripVertical className="h-4 w-4" />
            </button>
          )}
          <span className="tabular-nums text-muted-foreground">{number}</span>
        </div>
      </TableCell>
      {children}
    </tr>
  );
}
