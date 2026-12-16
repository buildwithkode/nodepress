'use client';

import { useRef, type ReactNode } from 'react';
import { ChevronDown, Copy, Trash2 } from 'lucide-react';
import { useTranslations } from 'use-intl';
import { Button } from '@/components/ui/button';
import { FoldPanel } from '@/components/FoldPanel';
import { AnimatedRow } from '@/components/AnimatedRow';
import { cn } from '@/lib/utils';

/** Label | Name | Type columns, shared by the card headers and the list header above them. */
const FIELD_COLUMNS = 'grid min-w-0 flex-1 items-start gap-3 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_7.5rem]';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  dragHandle?: ReactNode;
  number: number;
  name: string;
  fieldKey: string;
  type: string;
  required?: boolean;
  /** Another field uses this key. A closed row shows it in red, because Save stays disabled until it's fixed. */
  duplicate?: boolean;
  removeDisabled?: boolean;
  onRemove: () => void;
  /** Adds a copy of the field below it. */
  onDuplicate?: () => void;
  /** Just added by the editor: slide in. */
  appear?: boolean;
  children: ReactNode;
}

/** Column titles above a list of FieldCardRows, like ACF's field list. */
export function FieldListHeader() {
  const t = useTranslations('contentTypes');
  return (
    <div className="hidden items-center gap-2 px-3 pb-2 text-xs font-medium text-muted-foreground sm:flex">
      <span className="w-4 shrink-0" />
      <span className="w-6 shrink-0" />
      <div className={FIELD_COLUMNS}>
        <span>{t('editor.colLabel')}</span>
        <span>{t('editor.colName')}</span>
        <span>{t('editor.colType')}</span>
      </div>
      <span className="w-6 shrink-0" />
    </div>
  );
}

/**
 * One field of a content type or component. Closed, it is one line: number, label (with Edit,
 * Duplicate and Delete under it), name and type. Open, it shows its settings below. The controls stay
 * mounted when closed (only hidden), so a nested editor keeps its open layouts and row ids.
 */
export function FieldCardRow({ open, onOpenChange, dragHandle, number, name, fieldKey, type, required, duplicate, removeDisabled, onRemove, onDuplicate, appear, children }: Props) {
  const t = useTranslations('contentTypes');
  // The latest onRemove: a field slides out first, and its index may have changed by then.
  const onRemoveRef = useRef(onRemove);
  onRemoveRef.current = onRemove;
  const toggle = () => onOpenChange(!open);
  const action = 'inline-flex items-center gap-1 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40';
  return (
    <AnimatedRow appear={appear}>
    {(leave) => (
    <div className={cn('overflow-hidden rounded-md border bg-sidebar', open && 'border-foreground/20')}>
      <div className={cn('flex items-start gap-2 px-3 py-2.5', open && 'border-b bg-muted/40')}>
        <div className="flex h-6 items-center">{dragHandle}</div>
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold text-foreground select-none">
          {number}
        </span>
        <div className={FIELD_COLUMNS}>
          <div className="min-w-0">
            <button
              type="button"
              aria-expanded={open}
              onClick={toggle}
              className={cn(
                'block max-w-full truncate rounded-sm text-left text-sm font-semibold leading-6 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring',
                !name.trim() && 'text-muted-foreground',
              )}
            >
              {name.trim() || t('editor.fieldNamePlaceholder')}
              {required && <span className="text-destructive" title={t('editor.required')}> *</span>}
            </button>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
              <button type="button" onClick={toggle} className={cn(action, 'text-muted-foreground hover:text-foreground')}>
                {open ? t('editor.close') : t('editor.edit')}
              </button>
              {onDuplicate && (
                <button type="button" onClick={onDuplicate} className={cn(action, 'text-muted-foreground hover:text-foreground')}>
                  <Copy className="h-3 w-3" /> {t('editor.duplicate')}
                </button>
              )}
              <button
                type="button"
                disabled={removeDisabled}
                onClick={() => leave(() => onRemoveRef.current())}
                className={cn(action, 'text-destructive hover:text-destructive/80')}
                aria-label={t('editor.deleteField')}
              >
                <Trash2 className="h-3 w-3" /> {t('editor.delete')}
              </button>
              {/* Small screens hide the Name column: show the name here instead. */}
              {fieldKey && (
                <code className={cn('font-mono sm:hidden', duplicate ? 'text-destructive' : 'text-muted-foreground')}>{fieldKey}</code>
              )}
            </div>
          </div>
          <code className={cn('hidden truncate pt-0.5 font-mono text-xs leading-5 sm:block', duplicate ? 'text-destructive' : 'text-muted-foreground')}>
            {fieldKey}
          </code>
          <span className="hidden truncate text-sm leading-6 text-muted-foreground sm:block">{t(`fieldTypes.${type}`)}</span>
        </div>
        <button
          type="button"
          onClick={toggle}
          aria-label={open ? t('editor.close') : t('editor.edit')}
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ChevronDown className={cn('h-4 w-4 transition-transform', open && 'rotate-180')} />
        </button>
      </div>
      <FoldPanel open={open}>
        {children}
        <div className="flex justify-end border-t bg-muted/20 px-3 py-2">
          <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
            {t('editor.closeField')}
          </Button>
        </div>
      </FoldPanel>
    </div>
    )}
    </AnimatedRow>
  );
}
