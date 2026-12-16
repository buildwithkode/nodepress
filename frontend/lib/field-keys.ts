// Field keys in the content type editors. The server refuses two fields with
// the same key, so the editors flag duplicates as they happen and suggest a
// free key when a component is added twice.

/** The snake_case key saved for a field named `name` (what the backend stores). */
export const toFieldKey = (name: string) => name.trim().toLowerCase().replace(/[\s-]+/g, '_');

/**
 * The field name a new field gets from its label, like ACF: letters and numbers
 * kept (any script), everything else becomes one underscore. "Links (left column)"
 * → `links_left_column`.
 */
export const nameFromLabel = (label: string) =>
  label.trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_+|_+$/g, '');

/** A field name as it's typed: lowercase, spaces and dashes become underscores, other punctuation is dropped. */
export const cleanFieldName = (name: string) =>
  name.toLowerCase().replace(/[\s-]+/g, '_').replace(/[^\p{L}\p{N}_]/gu, '');

/**
 * A top-level field in editor state: `name` is its label, `key` its field name.
 * Loaded fields always carry `key` (their saved name), so editing the label never
 * renames them; a new field has none until someone types one, and follows its label.
 */
interface EditorField { name: string; key?: string; type?: string; component?: string; inline?: unknown; options?: { component?: string } }

/** The key a field in editor state saves under — inline component fields keep theirs as-is. */
export const editorFieldKey = (f: EditorField) =>
  f.inline ? f.name : f.key?.trim() ? toFieldKey(f.key) : nameFromLabel(f.name);

/** A field that comes from a component: a group/repeater using one, or an inline component field. */
export const isComponentField = (f: EditorField) =>
  !!f.component || ((f.type === 'group' || f.type === 'repeater') && !!f.options?.component);

/** Keys used by more than one named field. */
export function duplicateKeys(fields: EditorField[]): Set<string> {
  const seen = new Set<string>();
  const dupes = new Set<string>();
  for (const f of fields) {
    const key = editorFieldKey(f);
    if (!key) continue;
    if (seen.has(key)) dupes.add(key);
    seen.add(key);
  }
  return dupes;
}

/** Keys of every named field. */
export const takenKeys = (fields: EditorField[]) =>
  new Set(fields.map(editorFieldKey).filter(Boolean));

/** `name`, or `name 2`, `name 3`… — the first whose key isn't taken. */
export function freeFieldName(name: string, taken: Set<string>): string {
  if (!taken.has(nameFromLabel(name))) return name;
  let n = 2;
  while (taken.has(nameFromLabel(`${name} ${n}`))) n++;
  return `${name} ${n}`;
}

interface NestedEditorField { name: string; type?: string; options?: { subFields?: NestedEditorField[]; layouts?: { name: string; fields?: NestedEditorField[] }[] } }

/**
 * Repeated names inside containers, as paths (`sections.testimonial`,
 * `sections.hero.title`): layout names within a flexible field, and field keys
 * within a group, repeater or layout, at every level.
 */
export function nestedDuplicates(fields: NestedEditorField[], prefix = ''): string[] {
  const out: string[] = [];
  const repeats = (names: string[]) => {
    const seen = new Set<string>();
    return [...new Set(names.map(toFieldKey).filter((k) => k && (seen.has(k) || !seen.add(k))))];
  };
  for (const f of fields) {
    const path = `${prefix}${toFieldKey(f.name)}`;
    const subs = f.options?.subFields;
    if ((f.type === 'group' || f.type === 'repeater') && Array.isArray(subs)) {
      out.push(...repeats(subs.map((s) => s.name)).map((k) => `${path}.${k}`), ...nestedDuplicates(subs, `${path}.`));
    }
    const layouts = f.options?.layouts;
    if (f.type === 'flexible' && Array.isArray(layouts)) {
      out.push(...repeats(layouts.map((l) => l.name)).map((k) => `${path}.${k}`));
      for (const l of layouts) {
        const lf = l.fields ?? [];
        out.push(...repeats(lf.map((s) => s.name)).map((k) => `${path}.${toFieldKey(l.name)}.${k}`), ...nestedDuplicates(lf, `${path}.${toFieldKey(l.name)}.`));
      }
    }
  }
  return out;
}
