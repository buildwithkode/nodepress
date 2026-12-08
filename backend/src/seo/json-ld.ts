import { BadRequestException } from '@nestjs/common';

/**
 * Structured data (JSON-LD) templates, one per content type. A template is JSON
 * whose strings may hold {{placeholders}}:
 *
 *   {{title}} {{description}} {{image}} {{url}} {{locale}} {{slug}}
 *   {{createdAt}} {{updatedAt}} {{site.url}} {{site.name}} {{data.<field path>}}
 *
 * A string that is exactly one placeholder takes the value as is (numbers,
 * lists and objects stay typed); when that value is empty, the key is dropped,
 * so an optional field doesn't leave "" behind.
 */
export const JSON_LD_MAX_LENGTH = 20_000;
export const JSON_LD_VARIABLES = [
  'title', 'description', 'image', 'url', 'locale', 'slug', 'createdAt', 'updatedAt', 'site.url', 'site.name',
] as const;

const PLACEHOLDER = /\{\{\s*([\w.]+)\s*\}\}/g;
const ONLY_PLACEHOLDER = /^\{\{\s*([\w.]+)\s*\}\}$/;

const known = (name: string) =>
  (JSON_LD_VARIABLES as readonly string[]).includes(name) || /^data\.[a-z0-9_]+(\.[a-z0-9_]+)*$/i.test(name);

/** Checks a template from the admin and returns what to store (trimmed text, or null to clear it). */
export function normalizeJsonLd(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') throw new BadRequestException('jsonLd must be a string');
  const text = value.trim();
  if (!text) return null;
  if (text.length > JSON_LD_MAX_LENGTH) throw new BadRequestException(`jsonLd must be at most ${JSON_LD_MAX_LENGTH} characters`);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (err: any) {
    throw new BadRequestException(`jsonLd is not valid JSON: ${err?.message ?? 'parse error'}`);
  }
  if (!parsed || typeof parsed !== 'object') throw new BadRequestException('jsonLd must be a JSON object or a list of objects');
  const unknown = [...text.matchAll(PLACEHOLDER)].map((m) => m[1]).filter((n) => !known(n));
  if (unknown.length) {
    throw new BadRequestException(`jsonLd: unknown placeholder {{${unknown[0]}}} — use ${JSON_LD_VARIABLES.map((v) => `{{${v}}}`).join(', ')} or {{data.<field>}}`);
  }
  return text;
}

const isEmpty = (v: unknown) =>
  v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0)
  || (!!v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === 0);

function lookup(vars: Record<string, unknown>, name: string): unknown {
  if (name in vars) return vars[name];
  if (!name.startsWith('data.')) return undefined;
  let cur: unknown = vars.data;
  for (const part of name.slice(5).split('.')) {
    if (cur === null || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  // An image field stores { url, alt } — use the address; a multiple image field, its first image's.
  if (Array.isArray(cur) && cur[0] && typeof cur[0] === 'object' && typeof (cur[0] as any).url === 'string') return (cur[0] as any).url;
  if (cur && typeof cur === 'object' && !Array.isArray(cur) && typeof (cur as any).url === 'string') return (cur as any).url;
  return cur;
}

function render(node: unknown, vars: Record<string, unknown>): unknown {
  if (typeof node === 'string') {
    const only = node.match(ONLY_PLACEHOLDER);
    if (only) return lookup(vars, only[1]);
    return node.replace(PLACEHOLDER, (_, name) => {
      const v = lookup(vars, name);
      return isEmpty(v) || typeof v === 'object' ? '' : String(v);
    });
  }
  if (Array.isArray(node)) return node.map((n) => render(n, vars)).filter((n) => !isEmpty(n));
  if (node && typeof node === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(node)) {
      const r = render(v, vars);
      if (!isEmpty(r)) out[k] = r;
    }
    return out;
  }
  return node;
}

/** The template filled in for one page; null when there's no template or it no longer parses. */
export function renderJsonLd(template: string | null | undefined, vars: Record<string, unknown>): Record<string, unknown>[] | null {
  if (!template) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(template);
  } catch {
    return null;
  }
  const out = render(parsed, vars);
  const list = (Array.isArray(out) ? out : [out]).filter((o): o is Record<string, unknown> => !!o && typeof o === 'object' && !Array.isArray(o));
  return list.length ? list : null;
}
