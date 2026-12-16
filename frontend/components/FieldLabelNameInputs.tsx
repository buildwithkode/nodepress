'use client';

import { useId, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';
import { Input } from '@/components/ui/input';
import { cleanFieldName } from '@/lib/field-keys';
import { cn } from '@/lib/utils';
import { SettingRow } from '@/components/FieldSettings';

interface Props {
  /** What editors see on the entry form. */
  label: string;
  onLabelChange: (label: string) => void;
  /** The field name typed by hand, or undefined while it still follows the label. */
  name: string | undefined;
  onNameChange: (name: string) => void;
  /** The key the field saves under (the typed name, or the one made from the label). */
  fieldKey: string;
  /** Loaded from a saved schema: changing the name renames the field. */
  saved?: boolean;
  duplicate?: boolean;
  /** Small inputs without captions, for fields inside groups, repeaters and layouts. */
  compact?: boolean;
  /** Shown in an empty label box (e.g. the label the admin makes from the name). */
  labelPlaceholder?: string;
  /** The field type picker, shown as the first setting row. */
  typeField?: ReactNode;
  className?: string;
}

/**
 * A field's label and name side by side, like ACF. The label is free text; the
 * name is the key the website reads. A new field's name follows its label until
 * someone types one; a saved field keeps its name whatever happens to the label.
 */
export function FieldLabelNameInputs({ label, onLabelChange, name, onNameChange, fieldKey, saved, duplicate, compact, labelPlaceholder, typeField, className }: Props) {
  const t = useTranslations('contentTypes');
  const id = useId();
  const nameInput = (
    <Input
      id={`${id}-name`}
      value={name ?? fieldKey}
      placeholder={fieldKey || t('editor.fieldNamePlaceholderKey')}
      onChange={(e) => onNameChange(cleanFieldName(e.target.value))}
      aria-invalid={duplicate}
      aria-label={compact ? t('editor.fieldName') : undefined}
      className="font-mono"
      spellCheck={false}
      autoCapitalize="off"
      autoComplete="off"
    />
  );
  const labelInput = (
    <Input
      id={`${id}-label`}
      value={label}
      placeholder={labelPlaceholder || t('editor.fieldLabelPlaceholder')}
      onChange={(e) => onLabelChange(e.target.value)}
      aria-label={compact ? t('editor.fieldLabel') : undefined}
    />
  );
  const note = duplicate && fieldKey
    ? <p className="text-xs text-destructive px-0.5">{t('editor.duplicateKey', { key: fieldKey })}</p>
    : !compact && <p className="text-xs text-muted-foreground px-0.5">{saved ? t('editor.fieldNameRenameHint') : t('editor.fieldNameHint')}</p>;

  if (compact) {
    return (
      <div className={cn('flex min-w-0 flex-1 flex-col gap-1', className)}>
        <div className="flex min-w-0 flex-wrap gap-2">
          <div className="min-w-32 flex-1">{labelInput}</div>
          <div className="min-w-32 flex-1">{nameInput}</div>
        </div>
        {note}
      </div>
    );
  }
  // Full editor: one setting row each, like ACF (type, label, name).
  return (
    <>
      {typeField != null && (
        <SettingRow label={t('editor.fieldType')} help={t('editor.fieldTypeHelp')} required>
          <div className="max-w-sm">{typeField}</div>
        </SettingRow>
      )}
      <SettingRow label={t('editor.fieldLabel')} help={t('editor.fieldLabelHelp')} required htmlFor={`${id}-label`}>
        {labelInput}
      </SettingRow>
      <SettingRow
        label={t('editor.fieldName')}
        help={saved ? t('editor.fieldNameRenameHint') : t('editor.fieldNameHint')}
        required
        htmlFor={`${id}-name`}
      >
        {nameInput}
        {duplicate && fieldKey && <p className="mt-1 text-xs text-destructive px-0.5">{t('editor.duplicateKey', { key: fieldKey })}</p>}
      </SettingRow>
    </>
  );
}
