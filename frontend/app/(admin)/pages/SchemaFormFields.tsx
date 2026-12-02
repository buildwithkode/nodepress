'use client';

import { useState, type ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { FIELD_GRID, fieldCell } from '@/components/FieldWidth';
import { FoldPanel } from '@/components/FoldPanel';
import { cn } from '@/lib/utils';

interface SchemaField { name: string; label?: string; type: string; component?: string; width?: string; options?: any }

type ComponentPart = { key: string; title: string; component: string; kind?: string; fields: SchemaField[]; bare: boolean };
/** A run of ordinary fields (laid out on one grid), or one component box. */
type Part = { key: string; fields: SchemaField[] } | ComponentPart;

const toLabel = (name: string) => name.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
const isComponentPart = (p: Part): p is ComponentPart => 'component' in p;

/**
 * The schema in order, cut into parts: a group/repeater using a component is one box, a run of
 * inline fields from the same component is another, and the ordinary fields between them share a grid.
 */
function parts(schema: SchemaField[]): Part[] {
  const out: Part[] = [];
  schema.forEach((f, i) => {
    const last = out[out.length - 1];
    if ((f.type === 'group' || f.type === 'repeater') && f.options?.component) {
      out.push({ key: f.name, title: f.label?.trim() || toLabel(f.name), component: f.options.component, kind: f.type, fields: [f], bare: true });
    } else if (f.component) {
      if (i > 0 && schema[i - 1].component === f.component && last && isComponentPart(last) && !last.bare) last.fields.push(f);
      else out.push({ key: `inline:${f.name}`, title: toLabel(f.component), component: f.component, fields: [f], bare: false });
    } else if (last && !isComponentPart(last)) {
      last.fields.push(f);
    } else {
      out.push({ key: `fields:${f.name}`, fields: [f] });
    }
  });
  return out;
}

/**
 * The entry form's top-level fields in schema order. Fields that come from a component sit in a
 * collapsible box at the component's place in the list (the content type editor's Fields order).
 * Display only: every value keeps its own top-level path in the entry data.
 */
export function SchemaFormFields({ schema, renderField }: {
  schema: SchemaField[];
  /** Renders one top-level field; `bare` leaves out a group's/repeater's own label row. */
  renderField: (field: SchemaField, bare: boolean) => ReactNode;
}) {
  const [closed, setClosed] = useState<Record<string, boolean>>({});

  return (
    <div className="space-y-6">
      {parts(schema).map((p) => {
        if (!isComponentPart(p)) {
          return (
            <div key={p.key} className={FIELD_GRID}>
              {p.fields.map((f) => <div key={f.name} className={fieldCell(f.width)}>{renderField(f, false)}</div>)}
            </div>
          );
        }
        const open = !closed[p.key];
        return (
          <div key={p.key} className="rounded-md border border-emerald-400/40 bg-emerald-500/5" data-component-box={p.component}>
            <button
              type="button"
              className="flex w-full items-center gap-2 px-3 py-2 text-left"
              onClick={() => setClosed((c) => ({ ...c, [p.key]: open }))}
              aria-expanded={open}
            >
              <ChevronRight className={cn('h-4 w-4 shrink-0 transition-transform duration-200', open && 'rotate-90')} />
              <span className="flex-1 text-sm font-medium">{p.title}</span>
              <code className="text-[11px] text-muted-foreground font-mono">{p.component}</code>
              {p.kind === 'repeater' && (
                <span className="rounded bg-orange-100 px-1.5 py-0.5 text-[11px] font-medium text-orange-600">repeater</span>
              )}
            </button>
            {/* Kept mounted while folded so React Hook Form still validates and submits the fields. */}
            <FoldPanel open={open} className="border-t border-emerald-400/30 px-3 pt-4">
              <div className={FIELD_GRID}>
                {p.fields.map((f) => <div key={f.name} className={fieldCell(f.width)}>{renderField(f, p.bare)}</div>)}
              </div>
            </FoldPanel>
          </div>
        );
      })}
    </div>
  );
}
