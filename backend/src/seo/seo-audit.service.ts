import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { entryUrl } from '../common/entry-url';
import { filterUnauthorizedReadFields } from '../common/field-security.util';
import type { FieldDef } from '../fields/field.types';
import { SeoSettingsService } from './seo-settings';
import { resolvePageSeo } from './seo-head';

/**
 * Problems the audit looks for. Errors cost a page more than warnings.
 * Type-level ones (no_url_pattern, no_json_ld) are reported per content type.
 */
export const AUDIT_ISSUES = {
  missing_title: 'error',
  missing_description: 'error',
  duplicate_title: 'error',
  missing_image: 'warning',
  duplicate_description: 'warning',
  title_too_short: 'warning',
  title_too_long: 'warning',
  description_too_short: 'warning',
  description_too_long: 'warning',
  no_seo_title: 'warning',
  no_seo_description: 'warning',
  keyword_not_in_title: 'warning',
  keyword_not_in_description: 'warning',
  duplicate_keyword: 'warning',
} as const;
export type AuditIssue = keyof typeof AUDIT_ISSUES;

export const TITLE_RANGE = [30, 60] as const;
export const DESCRIPTION_RANGE = [70, 160] as const;
/** Pages with problems kept per run (the summary counts all of them). */
const MAX_DETAILS = 2000;
const KEEP_RUNS = 50;

export interface AuditPage {
  entryId: number;
  contentType: string;
  slug: string;
  locale: string;
  url: string;
  title: string;
  issues: AuditIssue[];
}

export interface AuditInput {
  id: number;
  slug: string;
  locale: string;
  seo: unknown;
  data: Record<string, unknown>;
  contentType: string;
  url: string;
}

/** Scores pages: each starts at 1, minus 0.25 per error and 0.1 per warning; the site score is the mean × 100. */
export function auditPages(pages: AuditInput[], defaultImage: string | null) {
  const resolved = pages.map((p) => ({ p, r: resolvePageSeo(p, { settings: { defaultImage } as any }) }));

  // Duplicates are counted within one language: translations share wording by design elsewhere.
  const counts = (key: 'title' | 'description') => {
    const m = new Map<string, number>();
    for (const { p, r } of resolved) {
      const v = r[key].toLowerCase();
      if (v) m.set(`${p.locale}\u0000${v}`, (m.get(`${p.locale}\u0000${v}`) ?? 0) + 1);
    }
    return m;
  };
  const titles = counts('title');
  // Focus keywords, compared the way a reader would: case and spacing ignored.
  const keywordOf = (p: { seo: unknown }) => {
    const k = (p.seo as { focusKeyword?: unknown } | null)?.focusKeyword;
    return typeof k === 'string' ? k.trim().replace(/\s+/g, ' ').toLowerCase() : '';
  };
  const keywords = new Map<string, number>();
  for (const { p } of resolved) {
    const k = keywordOf(p);
    if (k) keywords.set(`${p.locale}\u0000${k}`, (keywords.get(`${p.locale}\u0000${k}`) ?? 0) + 1);
  }
  const descriptions = counts('description');

  let total = 0;
  const summary: Partial<Record<AuditIssue, number>> = {};
  const withIssues: AuditPage[] = [];
  for (const { p, r } of resolved) {
    const issues: AuditIssue[] = [];
    if (!r.title) issues.push('missing_title');
    else {
      if (r.titleSource !== 'seo') issues.push('no_seo_title');
      if (r.title.length < TITLE_RANGE[0]) issues.push('title_too_short');
      if (r.title.length > TITLE_RANGE[1]) issues.push('title_too_long');
      if ((titles.get(`${p.locale}\u0000${r.title.toLowerCase()}`) ?? 0) > 1) issues.push('duplicate_title');
    }
    if (!r.description) issues.push('missing_description');
    else {
      if (r.descriptionSource !== 'seo') issues.push('no_seo_description');
      if (r.description.length < DESCRIPTION_RANGE[0]) issues.push('description_too_short');
      if (r.descriptionSource === 'seo' && r.description.length > DESCRIPTION_RANGE[1]) issues.push('description_too_long');
      if ((descriptions.get(`${p.locale}\u0000${r.description.toLowerCase()}`) ?? 0) > 1) issues.push('duplicate_description');
    }
    if (!r.image) issues.push('missing_image');
    const keyword = keywordOf(p);
    if (keyword) {
      if (r.title && !r.title.toLowerCase().includes(keyword)) issues.push('keyword_not_in_title');
      if (r.description && !r.description.toLowerCase().includes(keyword)) issues.push('keyword_not_in_description');
      if ((keywords.get(`${p.locale}\u0000${keyword}`) ?? 0) > 1) issues.push('duplicate_keyword');
    }

    const errors = issues.filter((i) => AUDIT_ISSUES[i] === 'error').length;
    const warnings = issues.length - errors;
    total += Math.max(0, 1 - 0.25 * errors - 0.1 * warnings);
    for (const i of issues) summary[i] = (summary[i] ?? 0) + 1;
    if (issues.length) {
      withIssues.push({ entryId: p.id, contentType: p.contentType, slug: p.slug, locale: p.locale, url: p.url, title: r.title, issues });
    }
  }

  return {
    score: pages.length ? Math.round((total / pages.length) * 100) : 100,
    pages: pages.length,
    issues: withIssues.length,
    summary,
    details: withIssues,
  };
}

@Injectable()
export class SeoAuditService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SeoSettingsService,
  ) {}

  /** Checks every published, indexable page of the types in the sitemap, saves the run and returns it. */
  async run(userId?: number) {
    const ctx = await this.settings.context();
    const types = await this.prisma.contentType.findMany({
      select: { id: true, name: true, displayName: true, schema: true, allowedMethods: true, urlPattern: true, previewUrl: true, inSitemap: true, jsonLd: true },
    });
    const pageTypes = types.filter((ct) =>
      ct.inSitemap !== false && (!Array.isArray(ct.allowedMethods) || (ct.allowedMethods as string[]).includes('read')));
    const byId = new Map(pageTypes.map((ct) => [ct.id, ct]));

    const entries = await this.prisma.entry.findMany({
      where: { status: 'published', deletedAt: null, contentTypeId: { in: [...byId.keys()] } },
      select: { id: true, slug: true, locale: true, seo: true, data: true, contentTypeId: true },
    });
    const pages: AuditInput[] = entries
      .filter((e) => (e.seo as { noIndex?: boolean } | null)?.noIndex !== true)
      .map((e) => {
        const ct = byId.get(e.contentTypeId)!;
        return {
          id: e.id,
          slug: e.slug,
          locale: e.locale,
          seo: e.seo,
          data: filterUnauthorizedReadFields(e.data as Record<string, any>, ct.schema as unknown as FieldDef[], undefined) ?? {},
          contentType: ct.name,
          url: entryUrl(ctx.websiteUrl, ct, e.slug, e.locale, ctx.defaultLocale, e.seo),
        };
      });

    const result = auditPages(pages, ctx.settings.defaultImage);
    const used = new Set(entries.map((e) => e.contentTypeId));
    const typeNotes = pageTypes
      .filter((ct) => used.has(ct.id))
      .map((ct) => ({
        id: ct.id,
        name: ct.name,
        displayName: ct.displayName,
        noUrlPattern: !ct.urlPattern,
        noJsonLd: !ct.jsonLd,
      }))
      .filter((t) => t.noUrlPattern || t.noJsonLd);

    const run = await this.prisma.seoAuditRun.create({
      data: {
        score: result.score,
        pages: result.pages,
        issues: result.issues,
        summary: { issues: result.summary, types: typeNotes, noIndex: entries.length - pages.length, websiteUrl: ctx.websiteUrl } as any,
        details: result.details.slice(0, MAX_DETAILS) as any,
        userId: userId ?? null,
      },
    });
    // Keep the newest runs only.
    const old = await this.prisma.seoAuditRun.findMany({ orderBy: { id: 'desc' }, skip: KEEP_RUNS, select: { id: true } });
    if (old.length) await this.prisma.seoAuditRun.deleteMany({ where: { id: { in: old.map((o) => o.id) } } });
    return run;
  }

  /** The newest run with its page list, or null before the first run. */
  async latest() {
    return this.prisma.seoAuditRun.findFirst({ orderBy: { id: 'desc' } });
  }

  async get(id: number) {
    const run = await this.prisma.seoAuditRun.findUnique({ where: { id } });
    if (!run) throw new NotFoundException('Audit run not found');
    return run;
  }

  /** Scores over time, newest first (no page lists). */
  async history() {
    return this.prisma.seoAuditRun.findMany({
      orderBy: { id: 'desc' },
      take: KEEP_RUNS,
      select: { id: true, score: true, pages: true, issues: true, createdAt: true },
    });
  }
}
