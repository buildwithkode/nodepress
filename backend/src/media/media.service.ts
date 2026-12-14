import {
  Injectable,
  Inject,
  NotFoundException,
  BadRequestException,
  Logger,
} from '@nestjs/common';
import { existsSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'fs';
import { basename, resolve, join } from 'path';
import { PrismaService } from '../prisma/prisma.service';
import { STORAGE_ADAPTER, StorageAdapter } from './adapters/storage.adapter';
import { adapterAt, locate, MEDIA_STORAGES, MediaStorages } from './media-storages';
import { optimizeImage, isOptimizableImage } from './image-optimizer';
import { normalizeFocal } from './image-transform';
import { SvgRejectedError, sanitizeSvg, svgSize } from './svg-sanitize';
import { maxUploadBytes } from './upload-limits';
import { AuditService } from '../audit/audit.service';
import { WebhooksService } from '../webhooks/webhooks.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';

@Injectable()
export class MediaService {
  private readonly logger = new Logger(MediaService.name);
  private readonly uploadsDir = resolve(join(process.cwd(), 'uploads'));

  constructor(
    private prisma: PrismaService,
    @Inject(STORAGE_ADAPTER) private storage: StorageAdapter,
    @Inject(MEDIA_STORAGES) private storages: MediaStorages,
    private auditService: AuditService,
    private webhooks: WebhooksService,
    private realtime: RealtimeGateway,
  ) {}

  /**
   * Where a file is used: entries (trash included) whose data or SEO mention its
   * filename or WebP sibling, and the brand logo. `readableTypeIds` (null = all)
   * hides entries of types the caller can't read; they are only counted.
   */
  async usage(filename: string, readableTypeIds: number[] | null) {
    const media = await this.prisma.media.findUnique({
      where: { filename: basename(filename) },
      select: { filename: true, webpFilename: true, url: true },
    });
    if (!media) throw new NotFoundException('File not found');

    const like = (name: string) => `%${name.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    const a = like(media.filename);
    const b = like(media.webpFilename || media.filename);
    const rows = await this.prisma.$queryRaw<Array<{
      id: number; slug: string; locale: string; status: string; deletedAt: Date | null;
      contentTypeId: number; name: string; displayName: string | null;
    }>>`
      SELECT e.id, e.slug, e.locale, e.status, e."deletedAt", e."contentTypeId", ct.name, ct."displayName"
      FROM entries e JOIN content_types ct ON ct.id = e."contentTypeId"
      WHERE e.data::text LIKE ${a} OR e.data::text LIKE ${b}
         OR COALESCE(e.seo::text, '') LIKE ${a} OR COALESCE(e.seo::text, '') LIKE ${b}
      ORDER BY e."deletedAt" NULLS FIRST, e."updatedAt" DESC
      LIMIT 500`;

    const allowed = readableTypeIds && new Set(readableTypeIds);
    const visible = allowed ? rows.filter((r) => allowed.has(r.contentTypeId)) : rows;
    const setting = await this.prisma.setting.findUnique({ where: { id: 1 }, select: { brandLogoUrl: true } });
    const logo = setting?.brandLogoUrl ?? '';
    return {
      entries: visible.slice(0, 100).map((r) => ({
        id: r.id, slug: r.slug, locale: r.locale, status: r.status, trashed: r.deletedAt !== null,
        contentType: { id: r.contentTypeId, name: r.name, displayName: r.displayName },
      })),
      total: rows.length,
      hidden: rows.length - visible.length,
      brandLogo: !!logo && (logo.includes(media.filename) || (!!media.webpFilename && logo.includes(media.webpFilename))),
    };
  }

  /** The stored URL of a file, or null. */
  async urlOf(filename: string): Promise<string | null> {
    const media = await this.prisma.media.findUnique({ where: { filename: basename(filename) }, select: { url: true } });
    return media?.url ?? null;
  }

  /**
   * Process an upload from Multer:
   * 1. Optimize image if applicable (resize + WebP generation)
   * 2. Save to storage backend (local or S3)
   * 3. Persist metadata to DB
   */
  async processUpload(
    file: Express.Multer.File,
    actor?: { id: number; email: string; ip?: string },
  ) {
    if (!file) throw new BadRequestException('No file uploaded');

    let width: number | undefined;
    let height: number | undefined;
    let finalSize = file.size;
    let webpFilename: string | undefined;
    let webpUrl: string | undefined;

    // ── SVG: rebuilt from an allowlist (no script), never rasterized ─────
    if (file.mimetype === 'image/svg+xml') {
      let clean: string;
      try {
        clean = sanitizeSvg(readFileSync(file.path, 'utf8'));
      } catch (err) {
        try { unlinkSync(file.path); } catch { /* ignore */ }
        if (err instanceof SvgRejectedError) throw new BadRequestException(err.message);
        throw err;
      }
      writeFileSync(file.path, clean);
      finalSize = Buffer.byteLength(clean);
      ({ width, height } = svgSize(clean));
    }

    // ── Image optimization ────────────────────────────────────────────────
    if (isOptimizableImage(file.mimetype)) {
      const optimized = await optimizeImage(file.path, file.mimetype);
      if (optimized) {
        width = optimized.width;
        height = optimized.height;
        finalSize = optimized.size;

        // Upload WebP sibling if it was generated and has non-zero size
        if (optimized.webpSize > 0 && existsSync(optimized.webpPath)) {
          const webpName = basename(optimized.webpPath);
          webpUrl = await this.storage.save(
            optimized.webpPath,
            webpName,
            'image/webp',
          );
          webpFilename = webpName;
        }
      }
    }

    // ── Save original to storage ──────────────────────────────────────────
    const url = await this.storage.save(file.path, file.filename, file.mimetype);

    // ── Persist metadata to DB ────────────────────────────────────────────
    const record = await this.prisma.media.create({
      data: {
        filename: file.filename,
        webpFilename: webpFilename ?? null,
        url,
        webpUrl: webpUrl ?? null,
        originalName: file.originalname,
        mimetype: file.mimetype,
        size: finalSize,
        width: width ?? null,
        height: height ?? null,
        uploadedBy: actor?.id ?? null,
      },
    });

    if (actor) {
      await this.auditService.log(
        { id: actor.id, email: actor.email, ip: actor.ip },
        'created', 'media', file.filename,
        { size: finalSize, width, height },
      );
    }

    this.webhooks.fire('media.uploaded', {
      filename: file.filename,
      originalName: file.originalname,
      url,
      webpUrl: webpUrl ?? null,
      size: finalSize,
      width: width ?? null,
      height: height ?? null,
    });

    this.realtime.notifyMediaUploaded({
      id: record.id,
      filename: record.filename,
      url: record.url,
      mimetype: record.mimetype,
    });

    return record;
  }

  async findAll(page = 1, limit = 50, folderId?: number | null, search?: string) {
    const skip  = (page - 1) * limit;
    // folderId=null → unfiled (root); folderId=undefined → all files
    const where: any = folderId !== undefined ? { folderId } : {};
    // search: original name, stored filename or type (e.g. "pdf"), any case
    const q = (search ?? '').trim().slice(0, 200);
    if (q) {
      where.OR = ['originalName', 'filename', 'mimetype'].map((f) => ({ [f]: { contains: q, mode: 'insensitive' } }));
    }
    const [total, data] = await Promise.all([
      this.prisma.media.count({ where }),
      this.prisma.media.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
    ]);
    // storage: where each file is now (this server, the cloud storage, or another host).
    return {
      data: data.map((m) => ({ ...m, storage: locate(m, this.storages) })),
      meta: { total, page, limit, totalPages: Math.ceil(total / limit), maxUploadBytes: maxUploadBytes() },
    };
  }

  // ── Media Folders ─────────────────────────────────────────────────────────

  /** List all folders (flat list). The frontend builds the tree from parentId. */
  async listFolders() {
    return (this.prisma as any).mediaFolder.findMany({
      orderBy: [{ parentId: 'asc' }, { name: 'asc' }],
    });
  }

  async createFolder(name: string, parentId?: number) {
    if (!name?.trim()) throw new BadRequestException('Folder name is required');
    try {
      return await (this.prisma as any).mediaFolder.create({
        data: { name: name.trim(), parentId: parentId ?? null },
      });
    } catch (err: any) {
      if (err?.code === 'P2002') {
        throw new BadRequestException(`A folder named "${name}" already exists here`);
      }
      throw err;
    }
  }

  async renameFolder(id: number, name: string) {
    if (!name?.trim()) throw new BadRequestException('Folder name is required');
    const folder = await (this.prisma as any).mediaFolder.findUnique({ where: { id } });
    if (!folder) throw new NotFoundException(`Folder #${id} not found`);
    try {
      return await (this.prisma as any).mediaFolder.update({
        where: { id },
        data: { name: name.trim() },
      });
    } catch (err: any) {
      if (err?.code === 'P2002') {
        throw new BadRequestException(`A folder named "${name}" already exists here`);
      }
      throw err;
    }
  }

  async deleteFolder(id: number) {
    const folder = await (this.prisma as any).mediaFolder.findUnique({ where: { id } });
    if (!folder) throw new NotFoundException(`Folder #${id} not found`);
    // ON DELETE CASCADE removes child folders; ON DELETE SET NULL unfiles media
    await (this.prisma as any).mediaFolder.delete({ where: { id } });
    return { message: `Folder "${folder.name}" deleted` };
  }

  /** Move a media file into a folder (or to root when folderId is null). */
  async moveToFolder(filename: string, folderId: number | null) {
    const safe = basename(filename);
    const record = await this.prisma.media.findUnique({ where: { filename: safe } });
    if (!record) throw new NotFoundException(`File "${filename}" not found`);
    if (folderId !== null) {
      const folder = await (this.prisma as any).mediaFolder.findUnique({ where: { id: folderId } });
      if (!folder) throw new NotFoundException(`Folder #${folderId} not found`);
    }
    return this.prisma.media.update({
      where: { filename: safe },
      data: { folderId },
    });
  }

  async remove(filename: string, actor?: { id: number; email: string; ip?: string }, opts: { quiet?: boolean } = {}) {
    // Validate — no path traversal
    if (!filename || filename.includes('/') || filename.includes('\\') || filename.includes('..')) {
      throw new BadRequestException('Invalid filename');
    }
    const safe = basename(filename);

    // Find record in DB
    const record = await this.prisma.media.findUnique({ where: { filename: safe } });

    // Also check filesystem for local uploads that predate Phase 4 (no DB record)
    const localPath = join(this.uploadsDir, safe);
    const existsLocally = existsSync(localPath);

    if (!record && !existsLocally) {
      throw new NotFoundException(`File "${filename}" not found`);
    }

    // Delete from the storage the file is in (files can be on this server or in the
    // cloud storage); a file on another host only loses a stray local copy, if any.
    const at = record ? locate(record, this.storages) : 'local';
    const holder = adapterAt(at, this.storages) ?? this.storages.local;
    await holder.delete(safe);

    // Delete WebP sibling if it exists
    if (record?.webpFilename) {
      await holder.delete(record.webpFilename);
    }

    // Remove DB record
    if (record) {
      await this.prisma.media.delete({ where: { filename: safe } });
    }

    if (actor) {
      await this.auditService.log(
        { id: actor.id, email: actor.email, ip: actor.ip },
        'deleted', 'media', safe,
      );
    }

    this.webhooks.fire('media.deleted', { filename: safe });

    // A bulk delete sends one event at the end, so open libraries reload once.
    if (!opts.quiet) this.realtime.notifyMediaDeleted({ filename: safe });

    return { message: `File "${filename}" deleted` };
  }

  /**
   * Delete several files. Each goes through remove() (storage, WebP sibling, audit, webhook);
   * one that is missing or invalid is reported in `failed` and doesn't stop the rest.
   */
  async removeMany(filenames: string[], actor?: { id: number; email: string; ip?: string }) {
    const deleted: string[] = [];
    const failed: { filename: string; message: string }[] = [];
    for (const name of [...new Set(filenames)]) {
      try {
        await this.remove(name, actor, { quiet: true });
        deleted.push(basename(name));
      } catch (err) {
        failed.push({ filename: name, message: err instanceof Error ? err.message : String(err) });
      }
    }
    if (deleted.length) this.realtime.notifyMediaDeleted({ filename: deleted[deleted.length - 1] });
    return { deleted, failed };
  }

  /** Move several files into a folder (or out of every folder with null) in one update. */
  async moveMany(filenames: string[], folderId: number | null) {
    if (folderId !== null) {
      const folder = await (this.prisma as any).mediaFolder.findUnique({ where: { id: folderId } });
      if (!folder) throw new NotFoundException(`Folder #${folderId} not found`);
    }
    const names = [...new Set(filenames.map((f) => basename(f)))];
    const { count } = await this.prisma.media.updateMany({
      where: { filename: { in: names } },
      data: { folderId },
    });
    return { moved: count };
  }

  /**
   * Get or generate a transformed version of an image (resized, format-converted, compressed).
   * Cached to disk in `uploads/.cache/variants/` to avoid repeated re-compression.
   */
  /** Alt text and title (blank clears them). */
  async updateDetails(filename: string, details: { alt?: string | null; title?: string | null }) {
    const safe = basename(filename);
    const media = await this.prisma.media.findUnique({ where: { filename: safe }, select: { id: true } });
    if (!media) throw new NotFoundException(`File "${filename}" not found`);
    const clean = (v: string | null | undefined) => (v === undefined ? undefined : (v ?? '').trim() || null);
    const record = await this.prisma.media.update({
      where: { filename: safe },
      data: { alt: clean(details.alt), title: clean(details.title) },
    });
    return { ...record, storage: locate(record, this.storages) };
  }

  /** Set or clear (nulls) the focal point used for cover crops. */
  async setFocalPoint(filename: string, x: number | null, y: number | null) {
    const safe = basename(filename);
    const media = await this.prisma.media.findUnique({ where: { filename: safe } });
    if (!media) throw new NotFoundException(`File "${filename}" not found`);
    if (!media.mimetype.startsWith('image/')) throw new BadRequestException('Only images have a focal point');

    let focal: { x: number; y: number } | null = null;
    if (x !== null && x !== undefined) {
      focal = normalizeFocal(x, y);
      if (!focal) throw new BadRequestException('x and y must be numbers between 0 and 1');
    }
    return this.prisma.media.update({
      where: { filename: safe },
      data: { focalX: focal?.x ?? null, focalY: focal?.y ?? null },
    });
  }
}
