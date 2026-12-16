'use client';

import { useId, type ReactNode } from 'react';
import { Tabs as TabsPrimitive } from '@base-ui/react/tabs';
import { cn } from '@/lib/utils';
import { Switch } from '@/components/ui/switch';

export interface FieldSettingsTab {
  id: string;
  label: string;
  content: ReactNode;
}

/**
 * The settings of one open field, split into tabs like ACF (General, Validation, Presentation…).
 * Every panel stays mounted, so nested editors keep their state when another tab is shown.
 */
export function FieldSettingsTabs({ tabs }: { tabs: FieldSettingsTab[] }) {
  const shown = tabs.filter((t) => t.content != null && t.content !== false);
  return (
    <TabsPrimitive.Root defaultValue={shown[0]?.id} className="flex flex-col">
      <TabsPrimitive.List className="flex gap-1 overflow-x-auto overflow-y-hidden border-b px-2">
        {shown.map((tab) => (
          <TabsPrimitive.Tab
            key={tab.id}
            value={tab.id}
            className={cn(
              '-mb-px whitespace-nowrap border-b-2 border-transparent px-3 py-2 text-sm text-muted-foreground outline-none transition-colors',
              'hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50',
              'aria-selected:border-foreground aria-selected:font-medium aria-selected:text-foreground',
            )}
          >
            {tab.label}
          </TabsPrimitive.Tab>
        ))}
      </TabsPrimitive.List>
      {shown.map((tab) => (
        <TabsPrimitive.Panel key={tab.id} value={tab.id} keepMounted className="outline-none">
          {tab.content}
        </TabsPrimitive.Panel>
      ))}
    </TabsPrimitive.Root>
  );
}

/** One setting: its name and a short explanation on the left, the control on the right. */
export function SettingRow({ label, help, required, htmlFor, children }: {
  label: ReactNode;
  help?: ReactNode;
  required?: boolean;
  htmlFor?: string;
  children: ReactNode;
}) {
  return (
    <div className="grid gap-x-6 gap-y-2 border-b border-border/60 px-4 py-3 last:border-b-0 md:grid-cols-[14rem_minmax(0,1fr)]">
      <div className="min-w-0">
        <label htmlFor={htmlFor} className="block text-sm font-medium">
          {label}
          {required && <span className="text-destructive"> *</span>}
        </label>
        {help && <p className="mt-0.5 text-xs text-muted-foreground">{help}</p>}
      </div>
      <div className="min-w-0 self-center">{children}</div>
    </div>
  );
}

/** Full-width content inside a settings tab (sub-fields, choices…), separated like a row. */
export function SettingBlock({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('border-b border-border/60 px-4 py-3 last:border-b-0', className)}>{children}</div>;
}

/** A yes/no setting: an on/off switch named by the row's label. */
export function SettingSwitchRow({ label, help, checked, onCheckedChange }: {
  label: ReactNode;
  help?: ReactNode;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  const id = useId();
  return (
    <SettingRow label={label} help={help} htmlFor={id}>
      <div className="flex items-center">
        <Switch id={id} checked={checked} onCheckedChange={onCheckedChange} />
      </div>
    </SettingRow>
  );
}
