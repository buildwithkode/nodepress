'use client';

import { useTranslations } from 'use-intl';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

/** A whole number typed in a limit box, or undefined when it's empty or not a number. */
const toLimit = (raw: string): number | undefined => {
  if (!raw.trim()) return undefined;
  const n = Math.floor(Number(raw));
  return Number.isFinite(n) && n >= 0 ? n : undefined;
};

/** `options` with `key` set to `value`, or without it when the value is undefined. */
const withLimit = (options: any, key: 'minItems' | 'maxItems', value: number | undefined) => {
  const { [key]: _old, ...rest } = options ?? {};
  return value === undefined ? rest : { ...rest, [key]: value };
};

/**
 * Min and max for a list (a repeater's items, a multiple image field's images): `minItems` and
 * `maxItems` in the field's options. Empty means no limit, as the server reads them.
 */
export function ItemLimits({ options, onChange, label, hint, className }: {
  options: any;
  onChange: (options: any) => void;
  /** Shown before the boxes ("Items"); left out when the boxes sit next to their own label. */
  label?: string;
  hint: string;
  className?: string;
}) {
  const t = useTranslations('contentTypes');
  const min: number | undefined = options?.minItems;
  const max: number | undefined = options?.maxItems;
  const invalid = min !== undefined && max !== undefined && min > max;
  const box = (key: 'minItems' | 'maxItems', value: number | undefined, text: string) => (
    <label className="inline-flex items-center gap-1.5">
      <span>{text}</span>
      <Input
        type="number"
        inputMode="numeric"
        min={key === 'maxItems' ? 1 : 0}
        step={1}
        value={value ?? ''}
        onChange={(e) => onChange(withLimit(options, key, toLimit(e.target.value)))}
        aria-invalid={invalid}
        aria-label={`${label ?? ''} ${text}`.trim()}
        className="h-7 w-16 px-2 text-xs"
        data-testid={`item-limits-${key === 'minItems' ? 'min' : 'max'}`}
      />
    </label>
  );
  return (
    <div className={cn('flex flex-col items-end gap-0.5', className)}>
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground" title={hint}>
        {label && <span className="font-medium">{label}</span>}
        {box('minItems', min, t('editor.minItems'))}
        {box('maxItems', max, t('editor.maxItems'))}
      </div>
      {invalid && <p className="text-xs text-destructive">{t('editor.limitsInvalid')}</p>}
    </div>
  );
}

/**
 * An image field's own options: "Multiple images" (a list instead of one) and, once it's on,
 * how many images the list takes. Turning it off clears the limits, which only apply to a list.
 */
export function ImageFieldOptions({ options, onChange, className, part = 'both' }: {
  options: any;
  onChange: (options: any) => void;
  className?: string;
  /** In a sub-field row the checkbox sits in the row and the limits on a line below it. */
  part?: 'both' | 'toggle' | 'limits';
}) {
  const t = useTranslations('contentTypes');
  const multiple = !!options?.multiple;
  if (part === 'limits') {
    return multiple ? <ItemLimits options={options} onChange={onChange} label={t('editor.multipleImages')} hint={t('editor.imageLimitsHint')} className={cn('items-start', className)} /> : null;
  }
  return (
    <div className={cn('flex flex-wrap items-center gap-x-4 gap-y-1.5', className)}>
      <label className="inline-flex w-fit cursor-pointer items-center gap-2 text-xs text-muted-foreground" title={t('editor.multipleImagesHint')}>
        <Checkbox
          checked={multiple}
          onCheckedChange={(on) => {
            const { multiple: _m, minItems: _min, maxItems: _max, ...rest } = options ?? {};
            const next = on ? { ...rest, multiple: true } : rest;
            onChange(Object.keys(next).length ? next : undefined);
          }}
          data-testid="image-multiple"
        />
        {t('editor.multipleImages')}
      </label>
      {multiple && part === 'both' && <ItemLimits options={options} onChange={onChange} hint={t('editor.imageLimitsHint')} className="items-start" />}
    </div>
  );
}
