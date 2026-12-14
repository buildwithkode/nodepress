import type { FieldDef } from '../fields/field.types';

/** Field names read as an entry's title, in order (the admin lists use the same). */
const TITLE_FIELDS = ['title', 'name', 'heading', 'label'];
const COPY_SUFFIX = ' (Copy)';
/** SEO settings that point at the original page, so a copy must not keep them. */
const ORIGINAL_ONLY_SEO = ['path', 'canonical'];

/** "About" → "About (Copy)"; left alone when it already ends that way or wouldn't fit `maxLength`. */
function withSuffix(value: unknown, maxLength?: number): unknown {
  if (typeof value !== 'string' || !value.trim() || /\(copy\)$/i.test(value.trim())) return value;
  const next = value.trimEnd() + COPY_SUFFIX;
  return maxLength && next.length > maxLength ? value : next;
}

/**
 * What a duplicate starts with: the original's data with " (Copy)" after its
 * title (the first text field named title, name, heading or label), and its SEO
 * without the page path and canonical address — those belong to the original
 * page, so a copy left with them would open, or point search engines at, the
 * original. The SEO title gets " (Copy)" too, so two pages never share it.
 */
export function copyOfEntry(
  data: Record<string, any>,
  seo: Record<string, any> | null | undefined,
  schema: FieldDef[],
): { data: Record<string, any>; seo?: Record<string, any> } {
  const outData = { ...data };
  const titleField = TITLE_FIELDS.map((name) => schema.find((f) => f.name === name && (f.type === 'text' || f.type === 'textarea')))
    .find((f) => f && typeof outData[f.name] === 'string' && outData[f.name].trim());
  if (titleField) outData[titleField.name] = withSuffix(outData[titleField.name], (titleField.options as { maxLength?: number } | undefined)?.maxLength);

  if (!seo || typeof seo !== 'object') return { data: outData };
  const outSeo: Record<string, any> = { ...seo };
  for (const key of ORIGINAL_ONLY_SEO) delete outSeo[key];
  for (const key of ['title', 'ogTitle']) if (outSeo[key]) outSeo[key] = withSuffix(outSeo[key]);
  return { data: outData, seo: outSeo };
}
