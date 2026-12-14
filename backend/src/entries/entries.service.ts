import { isDeepStrictEqual } from 'util';
import { DEFAULT_CREATE_STATUS } from './entry-status';
import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
  Logger,
  Optional,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ModuleRef } from '@nestjs/core';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { WebhooksService } from '../webhooks/webhooks.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { CreateEntryDto, EntryStatus } from './dto/create-entry.dto';
import { UpdateEntryDto } from './dto/update-entry.dto';
import { DataValidator } from '../fields/data.validator';
import { FieldDef } from '../fields/field.types';
import { copyOfEntry } from './entry-copy';
import { normalizeDataKeys, injectRepeaterIds, needsRepeaterIds } from '../common/normalize';
import { sanitizeEntryData } from '../common/sanitize';
import { populateDeep } from '../common/populate.util';
import {
  FieldAccessRole, baseRoleName, filterUnauthorizedReadFields, protectedStoredFields, validateFieldWritePermissions,
} from '../common/field-security.util';
import { entriesToCsv, parseCsvToEntries } from '../common/csv.util';
import { PluginHookBus } from '../plugin/plugin-hook-bus';
import { RedirectsService } from '../redirects/redirects.service';
import { PluginEvents, EntryEventSource } from '../plugin/plugin.events';

export interface AdminListQuery {
  contentTypeId?: number;
  contentTypeIds?: number[]; // restrict to these content types (anonymous GraphQL: public types)
  status?: string;          // filter by status (draft | published | archived)
  deleted?: boolean;        // true = show only soft-deleted entries
  search?: string;          // full-text search on slug + data
  locale?: string;          // filter by locale (e.g. 'en', 'fr')
  /**
   * One row per page (content type + slug) instead of one per language: the
   * default-language entry, else the oldest translation. Ignored with `locale`.
   */
  group?: boolean;
  /** `recent`: most recently edited first, instead of the admin list's dragged order. */
  sort?: 'recent';
  page?: number;
  limit?: number;
  role?: FieldAccessRole;   // requesting user (role or { role, customRole }) for field-level security
}

/** Entry hooks get the base role as `role` (as before) plus `customRole` when the user has one. */
function hookRole(role?: FieldAccessRole): { role?: string; customRole?: string } {
  const customRole = role && typeof role === 'object' ? role.customRole ?? undefined : undefined;
  return { role: baseRoleName(role), ...(customRole ? { customRole } : {}) };
}

export interface PaginatedResult<T> {
  data: T[];
  meta: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}

import { assertValidSlug, canonicalLocale, SLUG_MAX } from '../common/slug-locale.util';
import { assertSingleEntryFree } from './single-entry';
import { assertSlugNotReserved } from '../common/reserved-slugs';
/** One entry for `writeSiteEntries`. */
export interface SiteEntryWrite {
  existingId?: number;
  publicId: string;
  slug: string;
  locale: string;
  status: string;
  data: Record<string, any>;
  seo?: any;
  publishAt?: string | null;
  /** Order in the admin list; left alone when the file has none (new ones then go first). */
  position?: number;
  createdAt?: string;
  /** Stay in the trash: only for a new entry. */
  deletedAt?: string | null;
}

/**
 * Put `moved` (in its new order) into the places its items hold in `all`;
 * everything else stays where it is. Items of `moved` missing from `all` are ignored.
 */
export function reorderSlots<T>(all: T[], moved: T[]): T[] {
  const set = new Set(moved.filter((m) => all.includes(m)));
  const queue = moved.filter((m) => set.has(m));
  return all.map((item) => (set.has(item) ? queue.shift()! : item));
}

@Injectable()
export class EntriesService {
  private readonly logger = new Logger(EntriesService.name);
  constructor(
    private prisma: PrismaService,
    private dataValidator: DataValidator,
    private webhooks: WebhooksService,
    private realtime: RealtimeGateway,
    private jwtService: JwtService,
    @Optional() private hookBus?: PluginHookBus,
    @Optional() private redirects?: RedirectsService,
    @Optional() private moduleRef?: ModuleRef,
  ) {}

  /**
   * Save a dragged order. `ids` are entries of one content type (the rows the
   * admin moved, e.g. one page of the list) in their new order. They take the
   * places those pages already held, so pages not shown keep theirs, and every
   * language of a page moves with it. Raw SQL on purpose: no `updatedAt`
   * change, no versions or webhooks; the public cache is cleared directly.
   */
  async reorder(contentTypeId: number, ids: number[]) {
    if (!Array.isArray(ids) || ids.length === 0 || ids.some((id) => !Number.isInteger(id)) || new Set(ids).size !== ids.length) {
      throw new BadRequestException('ids must be a non-empty list of distinct entry ids');
    }
    const rows = await this.prisma.entry.findMany({
      where: { id: { in: ids }, contentTypeId },
      select: { id: true, slug: true },
    });
    if (rows.length !== ids.length) throw new BadRequestException('Every id must be an entry of this content type');
    const slugOf = new Map(rows.map((r) => [r.id, r.slug]));
    const moved = [...new Set(ids.map((id) => slugOf.get(id)!))];

    // Every page of the type (trash included, so a restore keeps its place), in list order
    const pages = await this.prisma.$queryRaw<{ slug: string }[]>`
      SELECT slug FROM entries WHERE "contentTypeId" = ${contentTypeId}
      GROUP BY slug ORDER BY MIN(position) ASC, MAX("createdAt") DESC, slug ASC`;
    const order = reorderSlots(pages.map((p) => p.slug), moved);

    const values = order.map((slug, i) => Prisma.sql`(${slug}, ${i + 1}::int)`);
    const changed = await this.prisma.$executeRaw`
      UPDATE entries e SET position = v.pos
      FROM (VALUES ${Prisma.join(values)}) AS v(slug, pos)
      WHERE e."contentTypeId" = ${contentTypeId} AND e.slug = v.slug AND e.position <> v.pos`;
    if (changed > 0) {
      // Other admins with this list open reload it
      const type = await this.prisma.contentType.findUnique({ where: { id: contentTypeId }, select: { name: true } });
      if (type) this.realtime.notifyEntryUpdated({ id: ids[0], slug: slugOf.get(ids[0])!, contentType: type.name });
      try {
        const { DynamicApiService } = await import('../dynamic-api/dynamic-api.service');
        await this.moduleRef?.get(DynamicApiService, { strict: false })?.invalidateContentTypes([contentTypeId]);
      } catch (err: any) {
        this.logger.warn(`Public cache not cleared after reorder: ${err?.message}`);
      }
    }
    return { updated: changed };
  }

  /**
   * Emit a lifecycle event for each entry, in order. A PluginVetoError from a
   * before-hook propagates (and stops the loop) so the caller can abort.
   */
  private async emitForEntries(
    event: string,
    entries: Array<{ id: number; slug: string; status: string; locale?: string; data?: any; contentType?: { name: string } | null }>,
    source: EntryEventSource,
    extra: Record<string, any> = {},
  ) {
    if (!this.hookBus?.hasListeners(event)) return;
    for (const e of entries) {
      await this.hookBus.emit(event, {
        id: e.id,
        slug: e.slug,
        status: e.status,
        contentType: e.contentType?.name ?? '',
        locale: e.locale,
        data: e.data as Record<string, any>,
        source,
        ...extra,
      });
    }
  }

  /** Entries for bulk hooks — only queried when a plugin listens to one of `events`. */
  private async entriesForHooks(ids: number[], events: string[]) {
    if (!events.some((e) => this.hookBus?.hasListeners(e))) return [];
    return this.prisma.entry.findMany({ where: { id: { in: ids }, deletedAt: null }, include: { contentType: true } });
  }

  /** `source` tags the entry hooks when the write doesn't come from the admin editor (e.g. 'import'). */
  async create(dto: CreateEntryDto, actorId?: number, role?: FieldAccessRole, source?: EntryEventSource) {
    const contentType = await this.prisma.contentType.findUnique({
      where: { id: dto.contentTypeId },
    });

    if (!contentType) {
      throw new BadRequestException(`Content type #${dto.contentTypeId} not found`);
    }

    if (this.hookBus) {
      await this.hookBus.emit(PluginEvents.ENTRY_BEFORE_CREATE, {
        dto,
        data: dto.data,
        slug: dto.slug,
        status: dto.status,
        actorId,
        ...hookRole(role),
        contentType: contentType.name,
        ...(source ? { source } : {}),
      });
    }

    const schema = contentType.schema as unknown as FieldDef[];
    validateFieldWritePermissions(dto.data as Record<string, any>, undefined, schema, role);

    this.dataValidator.validate(
      dto.data as Record<string, unknown>,
      schema,
    );

    assertValidSlug(dto.slug);
    const locale = canonicalLocale(dto.locale);
    const existing = await this.prisma.entry.findUnique({
      where: { contentTypeId_slug_locale: { contentTypeId: dto.contentTypeId, slug: dto.slug, locale } },
    });

    if (existing) {
      throw new ConflictException(`Slug "${dto.slug}" already exists for locale "${locale}" in this content type`);
    }
    assertSlugNotReserved(contentType, dto.slug);
    await assertSingleEntryFree(this.prisma, contentType, dto.slug);

    const entry = await this.prisma.entry.create({
      data: {
        slug: dto.slug,
        locale,
        status: dto.status ?? DEFAULT_CREATE_STATUS,
        data: normalizeDataKeys(
          sanitizeEntryData(
            injectRepeaterIds(dto.data as Record<string, any>),
            schema,
          ),
        ),
        contentTypeId: dto.contentTypeId,
        seo: dto.seo ? { ...dto.seo } : null,
        publishAt: dto.publishAt ? new Date(dto.publishAt) : null,
      },
      include: { contentType: true },
    });

    this.webhooks.fire('entry.created', {
      id: entry.id,
      slug: entry.slug,
      status: entry.status,
      contentType: contentType.name,
    });

    this.realtime.notifyEntryCreated({
      id: entry.id,
      slug: entry.slug,
      contentType: contentType.name,
      locale: entry.locale,
    });

    if (this.hookBus) {
      await this.hookBus.emit(PluginEvents.ENTRY_AFTER_CREATE, {
        id: entry.id,
        slug: entry.slug,
        status: entry.status,
        contentType: contentType.name,
        data: entry.data as Record<string, any>,
        ...(source ? { source } : {}),
      });
    }

    return entry;
  }

  /**
   * A page of the admin list with one row per content type + slug. Filters
   * and search pick the matching entries first; each page then shows its
   * default-language entry if that matched, else its oldest match.
   */
  private async groupedPage(query: AdminListQuery, limit: number, skip: number): Promise<{ entries: any[]; total: number }> {
    const setting = await Promise.resolve()
      .then(() => this.prisma.setting.findUnique({ where: { id: 1 }, select: { defaultLocale: true } }))
      .catch(() => null);
    const defaultLocale = setting?.defaultLocale || 'en';

    const conds: Prisma.Sql[] = [query.deleted ? Prisma.sql`"deletedAt" IS NOT NULL` : Prisma.sql`"deletedAt" IS NULL`];
    if (query.contentTypeId) conds.push(Prisma.sql`"contentTypeId" = ${query.contentTypeId}`);
    if (query.contentTypeIds) {
      conds.push(query.contentTypeIds.length ? Prisma.sql`"contentTypeId" IN (${Prisma.join(query.contentTypeIds)})` : Prisma.sql`false`);
    }
    if (query.status) conds.push(Prisma.sql`status = ${query.status}`);

    const run = async (match: Prisma.Sql | null) => {
      const where = Prisma.join(match ? [...conds, match] : conds, ' AND ');
      const [countRow] = await this.prisma.$queryRaw<{ count: number }[]>`
        SELECT count(*)::int AS count FROM (
          SELECT DISTINCT "contentTypeId", slug FROM entries WHERE ${where}
        ) g`;
      const count = Number(countRow?.count ?? 0);
      if (!count) return { ids: [] as number[], count };
      const rows = await this.prisma.$queryRaw<{ id: number }[]>`
        SELECT id FROM (
          SELECT DISTINCT ON ("contentTypeId", slug) id, "createdAt", position
          FROM entries WHERE ${where}
          ORDER BY "contentTypeId", slug, (locale = ${defaultLocale}) DESC, id ASC
        ) r
        ORDER BY position ASC, "createdAt" DESC, id DESC
        LIMIT ${limit} OFFSET ${skip}`;
      return { ids: rows.map((r) => Number(r.id)), count };
    };

    const term = query.search?.trim();
    let result: { ids: number[]; count: number };
    if (!term) {
      result = await run(null);
    } else {
      try {
        result = await run(Prisma.sql`search_vector @@ plainto_tsquery('english', ${term})`);
      } catch {
        const like = `%${term.replace(/[%_]/g, '\\$&')}%`;
        result = await run(Prisma.sql`(LOWER(slug) LIKE LOWER(${like}) OR LOWER(COALESCE(data::text, '')) LIKE LOWER(${like}))`);
      }
    }
    if (!result.ids.length) return { entries: [], total: result.count };
    const raw = await this.prisma.entry.findMany({ where: { id: { in: result.ids } }, include: { contentType: true } });
    const byId = new Map(raw.map((e) => [e.id, e]));
    return { entries: result.ids.map((id) => byId.get(id)).filter(Boolean), total: result.count };
  }

  async findAll(query: AdminListQuery = {}): Promise<PaginatedResult<any>> {
    const page = Math.max(1, query.page ?? 1);
    const limit = Math.min(100, Math.max(1, query.limit ?? 20));
    const skip = (page - 1) * limit;

    const where: Prisma.EntryWhereInput = {
      deletedAt: query.deleted ? { not: null } : null,
    };

    if (query.contentTypeId) where.contentTypeId = query.contentTypeId;
    if (query.contentTypeIds) where.AND = [{ contentTypeId: { in: query.contentTypeIds } }];
    if (query.status) where.status = query.status;
    if (query.locale) where.locale = query.locale;

    let entries: any[] = [];
    let total = 0;

    if (query.group && !query.locale) {
      ({ entries, total } = await this.groupedPage(query, limit, skip));
    } else if (query.search?.trim()) {
      const term = query.search.trim();
      // Whole words in the slug and data, or any part of the slug (so typing "serv" finds "services")

      // Escape special LIKE pattern characters (% and _)
      const escapedTerm = term.replace(/[%_]/g, '\\$&');
      const like = `%${escapedTerm}%`;

      // Build extra WHERE conditions for contentTypeId, status, locale, deletedAt
      const whereConditions: Prisma.Sql[] = [];
      if (query.contentTypeId) {
        whereConditions.push(Prisma.sql`AND "contentTypeId" = ${query.contentTypeId}`);
      }
      if (query.contentTypeIds) {
        whereConditions.push(query.contentTypeIds.length
          ? Prisma.sql`AND "contentTypeId" IN (${Prisma.join(query.contentTypeIds)})`
          : Prisma.sql`AND false`);
      }
      if (query.status) {
        whereConditions.push(Prisma.sql`AND status = ${query.status}`);
      }
      if (query.locale) {
        whereConditions.push(Prisma.sql`AND locale = ${query.locale}`);
      }
      if (query.deleted) {
        whereConditions.push(Prisma.sql`AND "deletedAt" IS NOT NULL`);
      } else {
        whereConditions.push(Prisma.sql`AND "deletedAt" IS NULL`);
      }

      // Try PostgreSQL full-text search with plainto_tsquery
      try {
        const countResult = await this.prisma.$queryRaw<{ count: number }[]>`
          SELECT count(*)::int as count
          FROM entries
          WHERE (search_vector @@ plainto_tsquery('english', ${term}) OR LOWER(slug) LIKE LOWER(${like}))
            ${Prisma.join(whereConditions, ' ')}
        `;
        total = countResult[0]?.count != null ? Number(countResult[0].count) : 0;

        if (total > 0) {
          const res = await this.prisma.$queryRaw<{ id: number }[]>`
            SELECT id
            FROM entries
            WHERE (search_vector @@ plainto_tsquery('english', ${term}) OR LOWER(slug) LIKE LOWER(${like}))
              ${Prisma.join(whereConditions, ' ')}
            ORDER BY position ASC, "createdAt" DESC, id DESC
            LIMIT ${limit} OFFSET ${skip}
          `;
          const pageMatches = Array.isArray(res) ? res : (countResult[0]?.count != null ? countResult : []);
          const pageIds = pageMatches.map((m) => m.id);
          if (pageIds.length > 0) {
            const rawEntries = await this.prisma.entry.findMany({
              where: { id: { in: pageIds } },
              include: { contentType: true },
            });
            const entryMap = new Map(rawEntries.map((e) => [e.id, e]));
            entries = pageIds.map((id) => entryMap.get(id)).filter(Boolean);
          } else {
            entries = [];
          }
        } else {
          entries = [];
        }
      } catch {
        // Fallback: ILIKE search with pushed limit and count query
        const countResult = await this.prisma.$queryRaw<{ count: number }[]>`
          SELECT count(*)::int as count
          FROM entries
          WHERE (LOWER(slug) LIKE LOWER(${like}) OR LOWER(COALESCE(data::text, '')) LIKE LOWER(${like}))
            ${Prisma.join(whereConditions, ' ')}
        `;
        total = countResult[0]?.count != null ? Number(countResult[0].count) : countResult.length;

        if (total > 0) {
          const res = await this.prisma.$queryRaw<{ id: number }[]>`
            SELECT id
            FROM entries
            WHERE (LOWER(slug) LIKE LOWER(${like}) OR LOWER(COALESCE(data::text, '')) LIKE LOWER(${like}))
              ${Prisma.join(whereConditions, ' ')}
            ORDER BY position ASC, "createdAt" DESC, id DESC
            LIMIT ${limit} OFFSET ${skip}
          `;
          const pageMatches = Array.isArray(res) ? res : (countResult[0]?.count != null ? countResult : []);
          const pageIds = pageMatches.map((m) => m.id);
          if (pageIds.length > 0) {
            const rawEntries = await this.prisma.entry.findMany({
              where: { id: { in: pageIds } },
              include: { contentType: true },
            });
            const entryMap = new Map(rawEntries.map((e) => [e.id, e]));
            entries = pageIds.map((id) => entryMap.get(id)).filter(Boolean);
          } else {
            entries = [];
          }
        } else {
          entries = [];
        }
      }
    } else {
      const [countedTotal, fetchedEntries] = await Promise.all([
        this.prisma.entry.count({ where }),
        this.prisma.entry.findMany({
          where,
          // The order dragged in the admin list (new pages start first), or the latest edits (link picker)
          orderBy: query.sort === 'recent'
            ? [{ updatedAt: 'desc' }, { id: 'desc' }]
            : [{ position: 'asc' }, { createdAt: 'desc' }, { id: 'desc' }],
          skip,
          take: limit,
          include: { contentType: true },
        }),
      ]);
      total = countedTotal;
      entries = fetchedEntries;
    }

    // Process repeater IDs in-memory and filter read fields by role
    const data = entries.map((e) => {
      let entryData = e.data as Record<string, any>;
      if (needsRepeaterIds(entryData)) {
        entryData = injectRepeaterIds(entryData);
      }
      if (e.contentType?.schema) {
        entryData = filterUnauthorizedReadFields(
          entryData,
          e.contentType.schema as unknown as FieldDef[],
          query.role,
        );
      }
      return { ...e, data: entryData };
    });

    // Which locales each entry exists in (same content type + slug), so the
    // list can show missing translations. One query for the whole page.
    if (data.length > 0) {
      const siblings = await this.prisma.entry.findMany({
        where: {
          deletedAt: null,
          OR: data.map((e) => ({ contentTypeId: e.contentTypeId, slug: e.slug })),
        },
        select: { id: true, contentTypeId: true, slug: true, locale: true, status: true },
      });
      const byKey = new Map<string, Array<{ id: number; locale: string; status: string }>>();
      for (const s of siblings) {
        const key = `${s.contentTypeId}:${s.slug}`;
        if (!byKey.has(key)) byKey.set(key, []);
        byKey.get(key)!.push({ id: s.id, locale: s.locale, status: s.status });
      }
      for (const e of data as any[]) {
        const list = (byKey.get(`${e.contentTypeId}:${e.slug}`) ?? []).sort((a, b) => a.locale.localeCompare(b.locale));
        e.translations = list.length ? list.map((t) => t.locale) : [e.locale];
        // Each language's entry, so the list can open or act on any of them
        e.translationEntries = list.length ? list : [{ id: e.id, locale: e.locale, status: e.status }];
      }

      // Open change requests (review notes) per entry, for the list's note badge
      const open = await this.prisma.entryNote.groupBy({
        by: ['entryId'],
        where: { entryId: { in: data.map((e: any) => e.id) }, kind: 'changes', resolvedAt: null },
        _count: { _all: true },
      });
      const openBy = new Map(open.map((r) => [r.entryId, r._count._all]));
      for (const e of data as any[]) e.openNotes = openBy.get(e.id) ?? 0;
    }

    return {
      data,
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }

  async getCounts(): Promise<{ totals: Record<number, number>; pending: Record<number, number> }> {
    const [totalGroups, pendingGroups] = await Promise.all([
      this.prisma.entry.groupBy({
        by: ['contentTypeId'],
        where: { deletedAt: null },
        _count: { _all: true },
      }),
      this.prisma.entry.groupBy({
        by: ['contentTypeId'],
        where: { deletedAt: null, status: 'pending_review' },
        _count: { _all: true },
      }),
    ]);

    const totals: Record<number, number> = {};
    const pending: Record<number, number> = {};

    for (const g of totalGroups) {
      totals[g.contentTypeId] = g._count._all;
    }
    for (const g of pendingGroups) {
      pending[g.contentTypeId] = g._count._all;
    }

    return { totals, pending };
  }

  async findOne(id: number, populate: string[] = [], role?: FieldAccessRole) {
    const entry = await this.prisma.entry.findUnique({
      where: { id },
      include: { contentType: true },
    });

    if (!entry || entry.deletedAt !== null) {
      throw new NotFoundException(`Entry #${id} not found`);
    }

    let data = entry.data as Record<string, any>;
    if (needsRepeaterIds(data)) {
      data = injectRepeaterIds(data);
    }

    if (populate.length && entry.contentType) {
      const schema = entry.contentType.schema as unknown as FieldDef[];
      // No role = anonymous (GraphQL `entry`): never resolve drafts
      data = await populateDeep(data, schema, populate, this.prisma, 0, {
        ownerId: entry.publicId, readRole: role, publishedOnly: !role,
      });
    }

    if (entry.contentType?.schema) {
      data = filterUnauthorizedReadFields(
        data,
        entry.contentType.schema as unknown as FieldDef[],
        role,
      );
    }

    // Fetch sibling translations for the same contentTypeId & slug
    const translations = await this.prisma.entry.findMany({
      where: {
        contentTypeId: entry.contentTypeId,
        slug: entry.slug,
        deletedAt: null,
      },
      select: {
        id: true,
        locale: true,
        status: true,
        updatedAt: true,
      },
      orderBy: { id: 'asc' },
    });

    return { ...entry, data, translations };
  }

  /**
   * Copies an entry (data + SEO, same language; see `copyOfEntry` for what changes) into a new **draft** under the
   * first free `<slug>-copy`, `<slug>-copy-2`… slug. Goes through `create()`, so
   * validation, field write rules, hooks and webhooks run as for any new entry.
   */
  async duplicate(id: number, actorId?: number, role?: FieldAccessRole) {
    const source = await this.prisma.entry.findUnique({ where: { id } });
    if (!source || source.deletedAt !== null) throw new NotFoundException(`Entry #${id} not found`);

    const slug = await this.freeCopySlug(source.contentTypeId, source.slug, source.locale);
    const ct = await this.prisma.contentType.findUnique({ where: { id: source.contentTypeId }, select: { schema: true } });
    const copy = copyOfEntry((source.data ?? {}) as Record<string, any>, source.seo as Record<string, any> | null, (ct?.schema ?? []) as unknown as FieldDef[]);
    return this.create(
      {
        contentTypeId: source.contentTypeId,
        slug,
        locale: source.locale,
        status: 'draft',
        data: copy.data,
        ...(copy.seo ? { seo: copy.seo as any } : {}),
      },
      actorId,
      role,
    );
  }

  /** `about` → `about-copy`, then `about-copy-2`…; a copy of a copy counts on from the original. */
  private async freeCopySlug(contentTypeId: number, slug: string, locale: string): Promise<string> {
    const base = slug.replace(/-copy(?:-\d+)?$/, '').slice(0, SLUG_MAX - 12).replace(/[-_]+$/, '') || 'entry';
    const candidates = [`${base}-copy`, ...Array.from({ length: 98 }, (_, i) => `${base}-copy-${i + 2}`)];
    // Trashed entries still hold their slug (unique per type + slug + locale).
    const taken = new Set(
      (await this.prisma.entry.findMany({
        where: { contentTypeId, locale, slug: { in: candidates } },
        select: { slug: true },
      })).map((e) => e.slug),
    );
    const free = candidates.find((c) => !taken.has(c));
    if (!free) throw new ConflictException(`No free slug left for a copy of "${slug}"`);
    return free;
  }

  async createTranslation(
    id: number,
    targetLocale: string,
    copyData = true,
    actor?: { id: number; email: string },
  ) {
    const source = await this.prisma.entry.findUnique({
      where: { id },
      include: { contentType: true },
    });

    if (!source || source.deletedAt !== null) {
      throw new NotFoundException(`Source entry #${id} not found`);
    }

    if (!(targetLocale || '').trim()) {
      throw new BadRequestException('Target locale is required');
    }
    // Canonical form, so "pt-br" matches the "pt-BR" in Settings → Languages.
    const normLocale = canonicalLocale(targetLocale);

    // Check if translation already exists
    const existing = await this.prisma.entry.findUnique({
      where: {
        contentTypeId_slug_locale: {
          contentTypeId: source.contentTypeId,
          slug: source.slug,
          locale: normLocale,
        },
      },
    });

    if (existing && existing.deletedAt === null) {
      return { id: existing.id, isNew: false, locale: existing.locale };
    }

    const newEntry = await this.prisma.entry.create({
      data: {
        contentTypeId: source.contentTypeId,
        slug: source.slug,
        locale: normLocale,
        status: 'draft',
        data: copyData ? (source.data as any) : {},
        seo: copyData ? (source.seo as any) : undefined,
      },
      include: { contentType: true },
    });

    this.webhooks.fire('entry.created', {
      id: newEntry.id,
      slug: newEntry.slug,
      status: newEntry.status,
      contentType: source.contentType?.name,
      locale: newEntry.locale,
    });

    if (source.contentType) {
      this.realtime.notifyEntryCreated({
        id: newEntry.id,
        slug: newEntry.slug,
        contentType: source.contentType.name,
        locale: newEntry.locale,
      });
    }

    await this.emitForEntries(PluginEvents.ENTRY_AFTER_CREATE, [newEntry], 'translation');

    return { id: newEntry.id, isNew: true, locale: newEntry.locale };
  }

  async update(id: number, dto: UpdateEntryDto, actorId?: number, role?: FieldAccessRole, source?: EntryEventSource) {
    const entry = await this.findOne(id);
    const schema = entry.contentType.schema as unknown as FieldDef[];

    if (this.hookBus) {
      await this.hookBus.emit(PluginEvents.ENTRY_BEFORE_UPDATE, {
        id,
        dto,
        data: dto.data,
        actorId,
        ...hookRole(role),
        currentEntry: entry,
        contentType: entry.contentType?.name,
        ...(source ? { source } : {}),
      });

      if (dto.status === 'published' && entry.status !== 'published') {
        await this.hookBus.emit(PluginEvents.ENTRY_BEFORE_PUBLISH, { id, entry });
      }
    }

    if (dto.data !== undefined) {
      validateFieldWritePermissions(dto.data as Record<string, any>, entry.data as Record<string, any>, schema, role);
    }

    // Snapshot current state as a version before applying changes. `entry` came through findOne,
    // which leaves out restricted fields: the version keeps the stored data whole.
    const raw = await this.prisma.entry.findUnique({ where: { id }, select: { data: true } });
    await this.prisma.entryVersion.create({
      data: {
        entryId: entry.id,
        slug: entry.slug,
        data: (raw?.data ?? entry.data) as any,
        status: entry.status,
        createdBy: actorId ?? null,
      },
    });

    const updateData: any = {};
    // Translations are linked by slug, so every language of a page shares it:
    // a new slug renames them all (trashed ones too, so a restore stays linked).
    let siblings: Array<{ id: number; slug: string; status: string; locale: string }> = [];

    if (dto.slug !== undefined) {
      if (dto.slug !== entry.slug) {
        // Only a changed slug is checked, so older entries keep saving.
        assertValidSlug(dto.slug);
        assertSlugNotReserved(entry.contentType, dto.slug);
        siblings = await this.prisma.entry.findMany({
          where: { contentTypeId: entry.contentTypeId, slug: entry.slug, id: { not: entry.id } },
          select: { id: true, slug: true, status: true, locale: true, seo: true },
        });
        const locales = [entry.locale, ...siblings.map((s) => s.locale)];
        const conflict = await this.prisma.entry.findFirst({
          where: { contentTypeId: entry.contentTypeId, slug: dto.slug, locale: { in: locales } },
          select: { locale: true },
        });
        if (conflict) {
          throw new ConflictException(`Slug "${dto.slug}" already exists for locale "${conflict.locale}" in this content type`);
        }
      }
      updateData.slug = dto.slug;
    }

    if (dto.status !== undefined) {
      updateData.status = dto.status;
    }

    if (dto.data !== undefined) {
      // An update replaces the whole data, except the fields this role can't read or write: the
      // editor never saw them (findOne leaves them out) or may not change them, so a save that
      // leaves them out keeps their stored values. The result is checked in full: required
      // fields and list minimums included.
      const updateSchema = entry.contentType.schema as unknown as FieldDef[];
      const kept = protectedStoredFields(raw?.data as Record<string, any> | null, updateSchema, role);
      const nextData = { ...kept, ...(dto.data as Record<string, any>) };
      this.dataValidator.validate(nextData, updateSchema);
      updateData.data = normalizeDataKeys(
        sanitizeEntryData(
          injectRepeaterIds(nextData),
          entry.contentType.schema as unknown as FieldDef[],
        ),
      );
    }

    if (dto.seo !== undefined) {
      updateData.seo = dto.seo;
    }

    if (dto.publishAt !== undefined) {
      updateData.publishAt = dto.publishAt ? new Date(dto.publishAt) : null;
    }

    const [updated] = await this.prisma.$transaction([
      this.prisma.entry.update({
        where: { id },
        data: updateData,
        include: { contentType: true },
      }),
      ...(siblings.length
        ? [this.prisma.entry.updateMany({ where: { id: { in: siblings.map((s) => s.id) } }, data: { slug: updateData.slug } })]
        : []),
    ]) as [any, ...unknown[]];

    // Other languages renamed with it: their old public URLs redirect too.
    for (const sib of siblings) {
      await this.redirects?.entrySlugChanged(
        { ...sib, contentType: entry.contentType } as any,
        { slug: updateData.slug, status: sib.status },
      );
    }

    this.webhooks.fire('entry.updated', {
      id: updated.id,
      slug: updated.slug,
      status: updated.status,
      contentType: updated.contentType?.name,
    });

    // A published entry's old URL gets a 301 to the new one (REDIRECTS_ON_SLUG_CHANGE).
    if (updated.slug !== entry.slug) await this.redirects?.entrySlugChanged(entry, updated);

    this.realtime.notifyEntryUpdated({
      id: updated.id,
      slug: updated.slug,
      contentType: updated.contentType?.name ?? '',
      locale: updated.locale,
      status: updated.status,
    });

    if (this.hookBus) {
      await this.hookBus.emit(PluginEvents.ENTRY_AFTER_UPDATE, {
        id: updated.id,
        slug: updated.slug,
        status: updated.status,
        contentType: updated.contentType?.name,
        data: updated.data as Record<string, any>,
        ...(source ? { source } : {}),
      });

      if (updated.status === 'published' && entry.status !== 'published') {
        await this.hookBus.emit(PluginEvents.ENTRY_AFTER_PUBLISH, {
          id: updated.id,
          slug: updated.slug,
          status: updated.status,
          contentType: updated.contentType?.name,
        });
      }
    }

    return updated;
  }

  /** Soft delete — sets deletedAt timestamp. */
  async remove(id: number) {
    const entry = await this.findOne(id);

    if (this.hookBus) {
      await this.hookBus.emit(PluginEvents.ENTRY_BEFORE_DELETE, { id, entry });
    }

    await this.prisma.entry.update({ where: { id }, data: { deletedAt: new Date() } });

    this.webhooks.fire('entry.deleted', { id: entry.id, slug: entry.slug });

    this.realtime.notifyEntryDeleted({
      id: entry.id,
      slug: entry.slug,
      contentType: (entry as { contentType?: { name: string } }).contentType?.name,
    });

    if (this.hookBus) {
      await this.hookBus.emit(PluginEvents.ENTRY_AFTER_DELETE, {
        id: entry.id,
        slug: entry.slug,
        contentType: (entry as { contentType?: { name: string } }).contentType?.name,
      });
    }

    return { message: `Entry #${id} moved to trash` };
  }

  /** Restore a soft-deleted entry. */
  async restore(id: number) {
    const entry = await this.prisma.entry.findUnique({
      where: { id },
      include: { contentType: true },
    });

    if (!entry || entry.deletedAt === null) {
      throw new NotFoundException(`Deleted entry #${id} not found`);
    }

    const restored = await this.prisma.entry.update({
      where: { id },
      data: { deletedAt: null },
      include: { contentType: true },
    });

    this.webhooks.fire('entry.restored', { id: restored.id, slug: restored.slug });
    await this.emitForEntries(PluginEvents.ENTRY_AFTER_UPDATE, [restored], 'restore');

    return restored;
  }

  /** Permanently delete a soft-deleted entry. */
  async purge(id: number) {
    const entry = await this.prisma.entry.findUnique({ where: { id } });
    if (!entry) throw new NotFoundException(`Entry #${id} not found`);

    await this.prisma.entry.delete({ where: { id } });

    this.webhooks.fire('entry.purged', { id: entry.id, slug: entry.slug });

    return { message: `Entry #${id} permanently deleted` };
  }

  // ── Bulk operations ───────────────────────────────────────────────────────

  // Bulk actions fire the same hooks as single ones, per entry. Before-hooks
  // run for every entry first, so a veto rejects the whole batch untouched.

  async bulkDelete(ids: number[]) {
    const entries = await this.entriesForHooks(ids, [PluginEvents.ENTRY_BEFORE_DELETE, PluginEvents.ENTRY_AFTER_DELETE]);
    await this.emitForEntries(PluginEvents.ENTRY_BEFORE_DELETE, entries, 'bulk');
    const result = await this.prisma.entry.updateMany({
      where: { id: { in: ids }, deletedAt: null },
      data: { deletedAt: new Date() },
    });
    await this.emitForEntries(PluginEvents.ENTRY_AFTER_DELETE, entries, 'bulk');
    return { affected: result.count };
  }

  async bulkPublish(ids: number[]) {
    const entries = await this.entriesForHooks(ids, [PluginEvents.ENTRY_BEFORE_PUBLISH, PluginEvents.ENTRY_AFTER_PUBLISH, PluginEvents.ENTRY_AFTER_UPDATE]);
    const publishing = entries.filter((e) => e.status !== 'published');
    await this.emitForEntries(PluginEvents.ENTRY_BEFORE_PUBLISH, publishing, 'bulk');
    const result = await this.prisma.entry.updateMany({
      where: { id: { in: ids }, deletedAt: null },
      data: { status: 'published' },
    });
    const after = publishing.map((e) => ({ ...e, status: 'published' }));
    await this.emitForEntries(PluginEvents.ENTRY_AFTER_UPDATE, after, 'bulk');
    await this.emitForEntries(PluginEvents.ENTRY_AFTER_PUBLISH, after, 'bulk');
    return { affected: result.count };
  }

  /** archive / pending_review / staging — fire after-update per changed entry. */
  private async bulkSetStatus(ids: number[], status: EntryStatus) {
    const entries = await this.entriesForHooks(ids, [PluginEvents.ENTRY_AFTER_UPDATE]);
    const result = await this.prisma.entry.updateMany({
      where: { id: { in: ids }, deletedAt: null },
      data: { status },
    });
    await this.emitForEntries(
      PluginEvents.ENTRY_AFTER_UPDATE,
      entries.filter((e) => e.status !== status).map((e) => ({ ...e, status })),
      'bulk',
    );
    return { affected: result.count };
  }

  async bulkArchive(ids: number[]) {
    return this.bulkSetStatus(ids, 'archived');
  }

  async bulkSetPendingReview(ids: number[]) {
    return this.bulkSetStatus(ids, 'pending_review');
  }

  async bulkStage(ids: number[]) {
    return this.bulkSetStatus(ids, 'staging');
  }

  /**
   * Promote an entry across pipeline stages (draft -> pending_review -> staging -> published).
   * Automatically snapshots the state in `EntryVersion` and dispatches stage-specific webhooks.
   */
  async promote(entryId: number, targetStatus: EntryStatus, actorId?: number) {
    const entry = await this.findOne(entryId);

    const publishing = targetStatus === 'published' && entry.status !== 'published';
    if (publishing) await this.emitForEntries(PluginEvents.ENTRY_BEFORE_PUBLISH, [entry as any], 'promote');

    // Snapshot version before promotion
    await this.prisma.entryVersion.create({
      data: {
        entryId: entry.id,
        slug: entry.slug,
        data: entry.data as any,
        status: entry.status,
        createdBy: actorId ?? null,
      },
    });

    const updated = await this.prisma.entry.update({
      where: { id: entryId },
      // Only drafts are auto-published, so any other status drops a scheduled publish
      data: { status: targetStatus, ...(targetStatus !== 'draft' ? { publishAt: null } : {}) },
      include: { contentType: true },
    });

    // Fire stage-specific webhooks
    if (targetStatus === 'staging') {
      this.webhooks.fire('entry.staged', {
        id: updated.id,
        slug: updated.slug,
        status: updated.status,
        contentType: updated.contentType?.name,
        locale: updated.locale,
      });
    } else if (targetStatus === 'published') {
      this.webhooks.fire('entry.published', {
        id: updated.id,
        slug: updated.slug,
        status: updated.status,
        contentType: updated.contentType?.name,
        locale: updated.locale,
      });
    }

    this.webhooks.fire('entry.promoted', {
      id: updated.id,
      slug: updated.slug,
      previousStatus: entry.status,
      status: updated.status,
      contentType: updated.contentType?.name,
      locale: updated.locale,
    });

    this.realtime.notifyEntryUpdated({
      id: updated.id,
      slug: updated.slug,
      contentType: updated.contentType?.name ?? '',
      locale: updated.locale,
      status: updated.status,
    });

    await this.emitForEntries(PluginEvents.ENTRY_AFTER_UPDATE, [updated], 'promote');
    if (publishing) await this.emitForEntries(PluginEvents.ENTRY_AFTER_PUBLISH, [updated], 'promote');

    return updated;
  }

  /**
   * Bulk promote multiple entries to a target status with snapshots and notifications.
   */
  async bulkPromote(ids: number[], targetStatus: EntryStatus, actorId?: number) {
    let affected = 0;
    for (const id of ids) {
      try {
        await this.promote(id, targetStatus, actorId);
        affected++;
      } catch {}
    }
    return { affected };
  }

  // ── Content versioning ────────────────────────────────────────────────────

  async listVersions(entryId: number) {
    await this.findOne(entryId); // ensures entry exists + not deleted
    const versions = await this.prisma.entryVersion.findMany({
      where: { entryId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    // `createdBy` is the user's id; `author` is who the admin shows ("by Maya").
    const ids = [...new Set(versions.map((v) => v.createdBy).filter((n): n is number => n != null))];
    const users = ids.length
      ? await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, email: true } })
      : [];
    return versions.map((v) => {
      const u = users.find((x) => x.id === v.createdBy);
      return { ...v, author: u ? u.name?.trim() || u.email.split('@')[0] : null };
    });
  }

  // ── Import / Export ─────────────────────────────────────────────────────────

  /**
   * Export all non-deleted entries for a content type as JSON array or RFC 4180 CSV.
   */
  async exportEntries(
    contentTypeId: number,
    format: 'json' | 'csv' = 'json',
  ): Promise<{ data: any; format: string; filename: string; contentType: string } | any[]> {
    const contentType = await this.prisma.contentType.findUnique({ where: { id: contentTypeId } });
    if (!contentType) throw new BadRequestException(`Content type #${contentTypeId} not found`);

    const entries = await this.prisma.entry.findMany({
      where: { contentTypeId, deletedAt: null },
      orderBy: { createdAt: 'asc' },
      select: {
        publicId: true, slug: true, locale: true, status: true,
        data: true, seo: true, publishAt: true, createdAt: true, updatedAt: true,
      },
    });

    if (format === 'csv') {
      const csv = entriesToCsv(entries, (contentType.schema as any[]) || []);
      return {
        data: csv,
        format: 'csv',
        filename: `${contentType.name}-export.csv`,
        contentType: contentType.name,
      };
    }

    return entries;
  }

  /**
   * Site import (`SiteTransferService`): write prepared entries of one content type.
   * Each row carries its final publicId and, when it replaces an existing entry
   * (restoring it if it was in the trash), that entry's id. Relation values in
   * `data` already point at this install's publicIds.
   */
  async writeSiteEntries(
    contentTypeId: number,
    rows: SiteEntryWrite[],
    actorId?: number,
  ): Promise<{ created: number; updated: number; errors: string[] }> {
    const contentType = await this.prisma.contentType.findUnique({ where: { id: contentTypeId } });
    if (!contentType) throw new BadRequestException(`Content type #${contentTypeId} not found`);
    const schema = (contentType.schema as unknown as FieldDef[]) ?? [];
    let created = 0;
    let updated = 0;
    const errors: string[] = [];

    for (const row of rows) {
      const data = normalizeDataKeys(sanitizeEntryData(injectRepeaterIds(row.data ?? {}), schema));
      const fields = {
        status: row.status,
        data,
        seo: row.seo ?? Prisma.DbNull,
        publishAt: row.publishAt ? new Date(row.publishAt) : null,
        ...(Number.isInteger(row.position) && row.position !== 0 ? { position: row.position } : {}),
      };
      try {
        if (row.existingId) {
          // Keep what the import replaces, so it can be restored. An unchanged entry
          // adds nothing, or re-importing a file would bury the real history.
          const current = await this.prisma.entry.findUnique({ where: { id: row.existingId } });
          if (current && (current.status !== row.status || !isDeepStrictEqual(current.data, data))) {
            await this.prisma.entryVersion.create({
              data: {
                entryId: current.id,
                slug: current.slug,
                data: current.data as Prisma.InputJsonValue,
                status: current.status,
                createdBy: actorId ?? null,
              },
            });
          }
          const entry = await this.prisma.entry.update({
            include: { contentType: true },
            where: { id: row.existingId },
            data: { ...fields, deletedAt: null },
          });
          await this.emitForEntries(PluginEvents.ENTRY_AFTER_UPDATE, [entry], 'import');
          updated++;
        } else {
          const entry = await this.prisma.entry.create({
            include: { contentType: true },
            data: {
              ...fields,
              publicId: row.publicId,
              slug: row.slug,
              locale: row.locale,
              contentTypeId,
              deletedAt: row.deletedAt ? new Date(row.deletedAt) : null,
              ...(row.createdAt ? { createdAt: new Date(row.createdAt) } : {}),
            },
          });
          if (!row.deletedAt) await this.emitForEntries(PluginEvents.ENTRY_AFTER_CREATE, [entry], 'import');
          created++;
        }
      } catch (err: any) {
        errors.push(`${contentType.name}/${row.slug} (${row.locale}): ${err?.message ?? 'unknown error'}`);
      }
    }
    return { created, updated, errors };
  }

  /**
   * Import entries with support for JSON array, raw CSV, Dry-Run Preflight, and Duplicate Resolution.
   */
  async importEntries(
    contentTypeId: number,
    payload: any,
    actorId?: number,
  ): Promise<{
    dryRun?: boolean;
    valid?: boolean;
    total: number;
    toCreate: number;
    toUpdate: number;
    created?: number;
    updated?: number;
    skipped?: number;
    errors: string[];
    preview?: any[];
  }> {
    const contentType = await this.prisma.contentType.findUnique({ where: { id: contentTypeId } });
    if (!contentType) throw new BadRequestException(`Content type #${contentTypeId} not found`);

    let rows: Array<{ slug: string; locale?: string; status?: string; data?: Record<string, any>; seo?: any; publishAt?: string }> = [];
    let dryRun = false;
    let updateDuplicates = true;

    if (Array.isArray(payload)) {
      rows = payload;
    } else if (payload && typeof payload === 'object') {
      dryRun = !!payload.dryRun;
      updateDuplicates = payload.updateDuplicates !== false;
      if (payload.csvContent) {
        rows = parseCsvToEntries(payload.csvContent);
      } else if (Array.isArray(payload.entries)) {
        rows = payload.entries;
      }
    }

    if (rows.length === 0) {
      return {
        dryRun,
        valid: true,
        total: 0,
        toCreate: 0,
        toUpdate: 0,
        created: 0,
        updated: 0,
        skipped: 0,
        errors: ['No valid rows found in payload'],
        preview: [],
      };
    }

    // Identify which entries already exist
    const existingEntries = await this.prisma.entry.findMany({
      where: {
        contentTypeId,
        deletedAt: null,
      },
      select: { id: true, slug: true, locale: true },
    });
    const existingSet = new Set(existingEntries.map((e) => `${e.slug}::${e.locale}`));

    const errors: string[] = [];
    const preview: any[] = [];
    let toCreate = 0;
    let toUpdate = 0;

    // Validate rows
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const rowNum = i + 1;
      let rowValid = true;
      let rowError: string | undefined;
      let locale = 'en';
      try {
        locale = canonicalLocale(row.locale);
      } catch (err: any) {
        rowError = `Row #${rowNum}: ${err.message}`;
        rowValid = false;
      }

      if (!row.slug) {
        rowError = `Row #${rowNum}: missing slug`;
        rowValid = false;
      }

      const key = `${row.slug}::${locale}`;
      const isExisting = existingSet.has(key);

      // New entries need a URL-safe slug; existing ones are matched as they are.
      if (rowValid && !isExisting) {
        try {
          assertValidSlug(row.slug);
          assertSlugNotReserved(contentType, row.slug);
        } catch (err: any) {
          rowError = `Row #${rowNum}: ${err.message}`;
          rowValid = false;
        }
      }
      if (rowError) errors.push(rowError);

      if (rowValid) {
        if (isExisting) {
          toUpdate++;
        } else {
          toCreate++;
        }
      }

      preview.push({
        row: rowNum,
        slug: row.slug,
        locale,
        status: row.status || 'draft',
        isExisting,
        valid: rowValid,
        error: rowError,
        data: row.data || {},
      });
    }

    // If dryRun, return the validation report immediately without writing to DB
    if (dryRun) {
      return {
        dryRun: true,
        valid: errors.length === 0,
        total: rows.length,
        toCreate,
        toUpdate,
        errors,
        preview: preview.slice(0, 10),
      };
    }

    // Execute actual import
    let created = 0;
    let updated = 0;
    let skipped = 0;

    for (const row of rows) {
      if (!row.slug) continue;
      let locale = String(row.locale ?? 'en');

      try {
        locale = canonicalLocale(row.locale);
        const existing = await this.prisma.entry.findUnique({
          where: { contentTypeId_slug_locale: { contentTypeId, slug: row.slug, locale } },
        });

        const entryData = normalizeDataKeys(
          injectRepeaterIds((row.data ?? {}) as Record<string, any>),
        );

        if (existing && existing.deletedAt === null) {
          if (!updateDuplicates) {
            skipped++;
            continue;
          }
          const importedUpdate = await this.prisma.entry.update({
            include: { contentType: true },
            where: { id: existing.id },
            data: {
              status: (row.status as any) ?? existing.status,
              data: entryData,
              seo: row.seo ?? existing.seo,
              publishAt: row.publishAt ? new Date(row.publishAt) : existing.publishAt,
            },
          });
          await this.emitForEntries(PluginEvents.ENTRY_AFTER_UPDATE, [importedUpdate], 'import');
          updated++;
        } else {
          assertValidSlug(row.slug);
          assertSlugNotReserved(contentType, row.slug);
          await assertSingleEntryFree(this.prisma, contentType, row.slug);
          const importedCreate = await this.prisma.entry.create({
            include: { contentType: true },
            data: {
              slug: row.slug,
              locale,
              status: (row.status as any) ?? 'draft',
              data: entryData,
              contentTypeId,
              seo: row.seo ?? null,
              publishAt: row.publishAt ? new Date(row.publishAt) : null,
            },
          });
          await this.emitForEntries(PluginEvents.ENTRY_AFTER_CREATE, [importedCreate], 'import');
          created++;
        }
      } catch (err: any) {
        errors.push(`${row.slug} (${locale}): ${err?.message ?? 'unknown error'}`);
      }
    }

    return {
      total: rows.length,
      toCreate,
      toUpdate,
      created,
      updated,
      skipped,
      errors,
    };
  }

  /**
   * Generate a signed preview token for a draft entry.
   * The token encodes the entry's internal id and expires in 1 hour.
   * Pass it to GET /api/:type/:slug/preview?token=<token> to read the draft.
   */
  async generatePreviewToken(entryId: number): Promise<{ token: string; expiresAt: string }> {
    const entry = await this.prisma.entry.findUnique({ where: { id: entryId } });
    if (!entry) throw new NotFoundException(`Entry #${entryId} not found`);

    const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour
    const token = this.jwtService.sign(
      { sub: 'preview', entryId: entry.id, publicId: entry.publicId },
      { expiresIn: '1h' },
    );
    return { token, expiresAt: expiresAt.toISOString() };
  }

  async restoreVersion(entryId: number, versionId: number, actorId?: number) {
    const entry = await this.findOne(entryId);
    const version = await this.prisma.entryVersion.findUnique({
      where: { id: versionId },
    });

    if (!version || version.entryId !== entryId) {
      throw new NotFoundException(`Version #${versionId} not found for entry #${entryId}`);
    }

    // Snapshot current state before overwriting: the stored data whole (findOne leaves out restricted fields)
    const raw = await this.prisma.entry.findUnique({ where: { id: entryId }, select: { data: true } });
    await this.prisma.entryVersion.create({
      data: {
        entryId: entry.id,
        slug: entry.slug,
        data: (raw?.data ?? entry.data) as any,
        status: entry.status,
        createdBy: actorId ?? null,
      },
    });

    // Versions saved before restricted fields were kept in them lack those fields: a restore keeps
    // their current values instead of erasing them.
    const schema = (entry.contentType?.schema ?? []) as unknown as FieldDef[];
    const restored = { ...protectedStoredFields(raw?.data as Record<string, any> | null, schema), ...(version.data as Record<string, any>) };

    const updated = await this.prisma.entry.update({
      where: { id: entryId },
      data: { data: restored, status: version.status, slug: version.slug },
      include: { contentType: true },
    });

    this.webhooks.fire('entry.updated', {
      id: updated.id,
      slug: updated.slug,
      status: updated.status,
      contentType: updated.contentType?.name,
      restoredFromVersion: versionId,
    });
    await this.emitForEntries(PluginEvents.ENTRY_AFTER_UPDATE, [updated], 'restore', { restoredFromVersion: versionId });

    this.realtime.notifyEntryUpdated({
      id: updated.id,
      slug: updated.slug,
      contentType: updated.contentType?.name ?? '',
      locale: updated.locale,
      status: updated.status,
    });

    return updated;
  }
}
