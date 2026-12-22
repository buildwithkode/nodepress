import { BadRequestException, ConflictException, Inject, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { copyFileSync, existsSync, mkdirSync, renameSync, statSync, unlinkSync } from 'fs';
import { join, resolve } from 'path';
import { randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { JobsService, ClaimedJob } from '../jobs/jobs.service';
import { AppCacheService } from '../cache/app-cache.service';
import { AuditService } from '../audit/audit.service';
import { adapterAt, locate, MEDIA_STORAGES, MediaStorages, StorageLocation } from './media-storages';
import { safeDownload, SafeDownloadOptions } from '../importer/safe-download';
import { maxUploadBytes } from './upload-limits';
import { readImage } from './image-optimizer';
import {
  isSafeMediaName, localUploadName, MovableMedia, originOf, replaceLinks, replaceLinksInJson,
} from './media-move';

export const MEDIA_MOVE_JOB = 'media.move';

/** Files per job, and how long one job may spend before handing over to the next (the job lease is 2 min). */
const BATCH_FILES = 25;
const BATCH_MS = 40_000;
/** Failures kept for the admin to read; the rest are only counted. */
const MAX_FAILURES_LISTED = 100;
/** Most files one move may name (the media page sends its selection). */
export const MAX_MOVE_FILES = 5000;

/** What a file really is, when its library record was wrong. */
type ImageFacts = { size: number; width: number; height: number };

export type MoveTarget = 'local' | 'cloud';

/** What one move run has done so far. Carried from job to job; the newest job holds the latest numbers. */
export interface MoveRunState {
  runId: string;
  /** Where the files go: this server, or the cloud storage. */
  target: MoveTarget;
  /** The cloud storage the run was started with (null: none). Every batch checks it is still the same. */
  cloud: string | null;
  /** Only these media rows (a selection), or null for every file not yet at the target. */
  ids: number[] | null;
  /** Delete each file's old copy (this server or the cloud storage only) once its links point at the new one. */
  removeOld: boolean;
  /** Files to move when the run started. */
  total: number;
  moved: number;
  failed: number;
  failures: { filename: string; error: string }[];
  /** Old copies deleted (removeOld). */
  removed: number;
  /** Media rows up to this id have been looked at. */
  afterId: number;
  startedAt: string;
  finishedAt?: string;
  /** Entries and history rows whose links were updated. */
  entriesUpdated: number;
  versionsUpdated: number;
}

export interface MoveRequest {
  to: MoveTarget;
  /** Only these files; all files not yet at the target when omitted. */
  filenames?: string[];
  removeOld?: boolean;
}

const MEDIA_SELECT = { id: true, filename: true, webpFilename: true, url: true, webpUrl: true, mimetype: true, size: true } as const;

/**
 * Moves media files between this server's disk and the cloud storage set up in
 * Settings → Email & storage (S3, R2 or ImageKit), in either direction, for the
 * whole library or a selection. Files on some other host (an old bucket, a
 * previous server) can be moved to either. For each file it
 *
 *   1. reads the file (from this server's uploads folder, or by downloading its
 *      public link, with the same SSRF guard as the WordPress importer),
 *   2. stores it, and its WebP sibling, in the target storage under the same name,
 *   3. rewrites the old links to the new ones in entries (data and SEO, trash
 *      included), entry history and the brand/SEO/cookie-banner settings,
 *   4. points the media record at the new links,
 *   5. only when asked (removeOld), deletes the old copy, and only from this
 *      server or the cloud storage, never from another host.
 *
 * The work runs as a chain of `media.move` jobs (BATCH_FILES or BATCH_MS each),
 * so it survives restarts and never outlives a job lease. Each step is
 * idempotent: files are copied before any link changes, and the media record is
 * updated before an old copy is deleted.
 */
@Injectable()
export class MediaMoveService implements OnModuleInit {
  private readonly logger = new Logger(MediaMoveService.name);
  private readonly uploadsDir = resolve(join(process.cwd(), 'uploads'));
  private readonly stagingDir = join(this.uploadsDir, '.cache', 'moving');

  /**
   * Downloads of old links. Private addresses are refused unless
   * MEDIA_MOVE_ALLOW_PRIVATE=true (a self-hosted MinIO on the same network);
   * tests relax it here.
   */
  downloadPolicy: Pick<SafeDownloadOptions, 'allowPrivate' | 'timeoutMs'> = {
    allowPrivate: process.env.MEDIA_MOVE_ALLOW_PRIVATE === 'true',
    timeoutMs: 60_000,
  };

  constructor(
    private readonly prisma: PrismaService,
    @Inject(MEDIA_STORAGES) private readonly storages: MediaStorages,
    private readonly jobs: JobsService,
    private readonly cache: AppCacheService,
    private readonly audit: AuditService,
  ) {}

  onModuleInit() {
    this.jobs.registerHandler(MEDIA_MOVE_JOB, (payload: MoveRunState, job) => this.runBatch(payload, job));
  }

  private cloudDriver(): string | null {
    return this.storages.cloud?.driver ?? null;
  }

  /** Where a file is now. */
  locate(m: Pick<MovableMedia, 'filename' | 'webpFilename' | 'url' | 'webpUrl'>): StorageLocation {
    return locate(m, this.storages);
  }

  /** The storages, where new uploads go, and the newest move (the media page polls this). */
  async info() {
    return { uploadsTo: this.storages.uploadsTo, cloud: this.cloudDriver(), run: await this.lastRun() };
  }

  /** How many files are on this server, in the cloud storage and elsewhere (with their hosts), and the newest move. */
  async status() {
    const rows = await this.prisma.media.findMany({ select: MEDIA_SELECT, orderBy: { id: 'asc' } });
    const counts = { local: 0, cloud: 0, other: 0 };
    const bytes = { local: 0, cloud: 0, other: 0 };
    const sources = new Map<string, number>();
    for (const m of rows) {
      const at = this.locate(m);
      counts[at]++;
      bytes[at] += m.size || 0;
      if (at === 'other') sources.set(originOf(m.url), (sources.get(originOf(m.url)) ?? 0) + 1);
    }
    return {
      uploadsTo: this.storages.uploadsTo,
      cloud: this.cloudDriver(),
      total: rows.length,
      counts,
      bytes,
      sources: [...sources].map(([origin, count]) => ({ origin, count })).sort((a, b) => b.count - a.count),
      run: await this.lastRun(),
    };
  }

  /** Start moving files to this server or the cloud storage. One run at a time. */
  async start(req: MoveRequest, actor: { id: number; email: string; ip?: string }) {
    const target = req.to;
    if (target !== 'local' && target !== 'cloud') throw new BadRequestException('to must be "local" or "cloud"');
    if (target === 'cloud' && !this.storages.cloud) {
      throw new BadRequestException('No cloud storage is set up. Add S3, Cloudflare R2 or ImageKit in Settings → Email & storage first.');
    }
    const names = req.filenames;
    if (names !== undefined) {
      if (!Array.isArray(names) || names.length === 0 || names.some((n) => typeof n !== 'string')) {
        throw new BadRequestException('filenames must be a list of file names');
      }
      if (names.length > MAX_MOVE_FILES) throw new BadRequestException(`At most ${MAX_MOVE_FILES} files at a time`);
    }
    const rows = await this.prisma.media.findMany({
      where: names ? { filename: { in: names } } : {}, select: MEDIA_SELECT, orderBy: { id: 'asc' },
    });
    if (names && rows.length === 0) throw new NotFoundException('None of these files are in the media library');
    const toMove = rows.filter((m) => this.locate(m) !== target);
    if (toMove.length === 0) throw new BadRequestException(target === 'local' ? 'These files are already on this server' : 'These files are already in the cloud storage');

    const state: MoveRunState = {
      runId: `${Date.now().toString(36)}-${randomBytes(3).toString('hex')}`,
      target, cloud: this.cloudDriver(), ids: names ? toMove.map((m) => m.id) : null, removeOld: req.removeOld === true,
      total: toMove.length, moved: 0, failed: 0, failures: [], removed: 0, afterId: 0,
      startedAt: new Date().toISOString(), entriesUpdated: 0, versionsUpdated: 0,
    };
    // A transaction-scoped lock (never a session lock: Prisma pools connections),
    // so two clicks can't start two runs.
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('nodepress:media.move'))`;
      const running = await tx.job.count({ where: { type: MEDIA_MOVE_JOB, status: 'pending' } });
      if (running > 0) throw new ConflictException('Files are already being moved. Wait for that move to finish.');
      await tx.job.create({ data: { type: MEDIA_MOVE_JOB, payload: state as unknown as Prisma.InputJsonValue, maxAttempts: 3 } });
    });
    this.jobs.wake();
    await this.audit.log(actor, 'updated', 'media', 'storage-move', {
      to: target === 'cloud' ? this.cloudDriver() : 'local', files: toMove.length, removeOld: state.removeOld,
      ...(names ? { filenames: toMove.slice(0, 50).map((m) => m.filename) } : {}),
    });
    return { run: await this.lastRun() };
  }

  /** The newest run: running while its last job is pending, else done or failed. */
  private async lastRun() {
    const job = await this.prisma.job.findFirst({ where: { type: MEDIA_MOVE_JOB }, orderBy: { id: 'desc' } });
    if (!job) return null;
    const { ids, ...state } = job.payload as unknown as MoveRunState;
    const status = job.status === 'pending' ? 'running' : job.status === 'failed' ? 'failed' : 'done';
    return { ...state, selection: Array.isArray(ids), status, error: job.status === 'failed' ? job.lastError : null, attempts: job.attempts };
  }

  // ── The job ─────────────────────────────────────────────────────────────────

  /** One batch: move up to BATCH_FILES files, update links, then queue the next batch if any remain. */
  async runBatch(payload: MoveRunState, job?: ClaimedJob): Promise<void> {
    const cloud = this.cloudDriver();
    if ((payload.cloud ?? null) !== cloud) {
      // Another instance (or this one after a restart) runs with different storage.
      throw new Error(`This server's cloud storage is "${cloud ?? 'none'}", but the move was started with "${payload.cloud ?? 'none'}". Restart every server with the same storage, or start the move again.`);
    }
    const target: MoveTarget = payload.target === 'cloud' ? 'cloud' : 'local';
    const state: MoveRunState = { ...payload, target, removed: payload.removed ?? 0, failures: [...(payload.failures ?? [])] };
    // Rows after afterId, within the selection when there is one (one `id` filter: two would overwrite each other).
    const idsAfter = (afterId: number) => (Array.isArray(payload.ids) ? { in: payload.ids, gt: afterId } : { gt: afterId });
    const until = Date.now() + BATCH_MS;
    const done: { media: MovableMedia; from: StorageLocation; url: string; webpUrl: string | null; actual?: ImageFacts }[] = [];
    let more = true;

    while (done.length < BATCH_FILES && Date.now() < until) {
      const rows = await this.prisma.media.findMany({
        where: { id: idsAfter(state.afterId) }, select: MEDIA_SELECT, orderBy: { id: 'asc' }, take: 50,
      });
      if (rows.length === 0) { more = false; break; }
      let stopped = false;
      for (const m of rows) {
        if (done.length >= BATCH_FILES || Date.now() >= until) { stopped = true; break; }
        state.afterId = m.id;
        const from = this.locate(m);
        if (from === target) continue;
        try {
          done.push({ media: m, from, ...(await this.copyFile(m, target)) });
        } catch (err: any) {
          state.failed++;
          if (state.failures.length < MAX_FAILURES_LISTED) state.failures.push({ filename: m.filename, error: String(err?.message ?? err).slice(0, 300) });
          this.logger.warn(`Moving ${m.filename} failed: ${err?.message ?? err}`);
        }
      }
      if (stopped) break;
    }

    // Links first, then the records, then (if asked) the old copies: if this job dies
    // in between, the next try copies the same files again and finds the links done.
    const links = new Map<string, string>();
    for (const d of done) {
      if (d.media.url !== d.url) links.set(d.media.url, d.url);
      if (d.media.webpUrl && d.webpUrl && d.media.webpUrl !== d.webpUrl) links.set(d.media.webpUrl, d.webpUrl);
    }
    const rewritten = await this.rewriteLinks(links);
    state.entriesUpdated += rewritten.entries;
    state.versionsUpdated += rewritten.versions;
    for (const d of done) {
      await this.prisma.media.update({ where: { id: d.media.id }, data: { url: d.url, webpUrl: d.webpUrl, ...d.actual } });
    }
    state.moved += done.length;
    if (state.removeOld) {
      for (const d of done) state.removed += await this.removeOldCopy(d.media, d.from);
    }

    if (more) {
      const remaining = await this.prisma.media.count({ where: { id: idsAfter(state.afterId) } });
      more = remaining > 0;
    }
    if (!more) state.finishedAt = new Date().toISOString();
    if (job) await this.prisma.job.update({ where: { id: job.id }, data: { payload: state as unknown as Prisma.InputJsonValue } });
    if (more) await this.jobs.enqueue(MEDIA_MOVE_JOB, state as unknown as Record<string, any>, { maxAttempts: 3 });
    else this.logger.log(`Media move ${state.runId} finished: ${state.moved} moved, ${state.failed} failed${state.removeOld ? `, ${state.removed} old copies deleted` : ''}`);
  }

  /** Delete a moved file's old copy from this server or the cloud storage. Returns 1 when deleted. */
  private async removeOldCopy(m: MovableMedia, from: StorageLocation): Promise<number> {
    const adapter = adapterAt(from, this.storages);
    if (!adapter) return 0; // another host: never touched
    try {
      await adapter.delete(m.filename);
      if (m.webpFilename) await adapter.delete(m.webpFilename);
      return 1;
    } catch (err: any) {
      this.logger.warn(`Deleting the old copy of ${m.filename} failed (the move itself succeeded): ${err?.message ?? err}`);
      return 0;
    }
  }

  /** Store one file (and its WebP sibling) in the target storage. Returns the new links. */
  private async copyFile(m: MovableMedia, target: MoveTarget): Promise<{ url: string; webpUrl: string | null; actual?: ImageFacts }> {
    if (!isSafeMediaName(m.filename) || (m.webpFilename && !isSafeMediaName(m.webpFilename))) {
      throw new Error('Unsafe file name, skipped');
    }
    let actual: ImageFacts | undefined;
    const url = await this.copyOne(m.filename, m.url, m.mimetype, m.size, target, (facts) => { actual = facts; });
    const webpUrl = m.webpFilename && m.webpUrl
      ? await this.copyOne(m.webpFilename, m.webpUrl, 'image/webp', null, target)
      : m.webpUrl;
    return { url, webpUrl, actual };
  }

  private async copyOne(name: string, oldUrl: string, mimetype: string, expectedSize: number | null, target: MoveTarget, onActual?: (facts: ImageFacts) => void): Promise<string> {
    const cloud = this.storages.cloud;
    if (target === 'cloud' && !cloud) throw new Error('No cloud storage is set up');
    const adapter = target === 'cloud' ? cloud!.adapter : this.storages.local;
    const newUrl = adapter.getUrl(name);
    const onDiskPath = join(this.uploadsDir, name);
    const onDisk = existsSync(onDiskPath) && localUploadName(oldUrl, name);

    // Local → local (APP_URL changed): the file is already where it belongs.
    if (target === 'local' && onDisk) return newUrl;

    mkdirSync(this.stagingDir, { recursive: true });
    const staging = join(this.stagingDir, `${randomBytes(6).toString('hex')}-${name}`);
    try {
      if (onDisk) {
        // Never hand the original to a remote adapter: save() deletes the file it uploads.
        copyFileSync(onDiskPath, staging);
      } else {
        await safeDownload(oldUrl, staging, {
          maxBytes: Math.max(maxUploadBytes(), 50 * 1024 * 1024),
          timeoutMs: this.downloadPolicy.timeoutMs,
          maxRedirects: 3,
          allowPrivate: this.downloadPolicy.allowPrivate,
        });
      }
      const bytes = statSync(staging).size;
      if (bytes === 0) throw new Error(`${oldUrl} is empty`);
      if (expectedSize && bytes !== expectedSize) {
        // Older versions saved a WebP upload's size from before it was optimized. A
        // complete image is moved and its record corrected; anything else is refused.
        const facts = await readImage(staging, mimetype);
        if (!facts) throw new Error(`${oldUrl} is ${bytes} bytes, the library expected ${expectedSize}`);
        onActual?.(facts);
      }
      if (target === 'local') {
        renameSync(staging, onDiskPath);
        return newUrl;
      }
      const saved = await adapter.save(staging, name, mimetype);
      return saved || newUrl;
    } finally {
      if (existsSync(staging)) {
        try { unlinkSync(staging); } catch { /* best effort */ }
      }
    }
  }

  /**
   * Swap old links for new ones in entries (through Prisma, so caches, search
   * and CDN purges follow; `updatedAt` is kept), entry history and the settings
   * that can hold an image link.
   */
  private async rewriteLinks(links: Map<string, string>): Promise<{ entries: number; versions: number }> {
    if (links.size === 0) return { entries: 0, versions: 0 };
    const like = (s: string) => `%${s.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    const patterns = [...links.keys()].map(like);

    const entryIds = await this.prisma.$queryRaw<{ id: number }[]>`
      SELECT id FROM entries
      WHERE data::text LIKE ANY(${patterns}::text[]) OR COALESCE(seo::text, '') LIKE ANY(${patterns}::text[])`;
    let entries = 0;
    for (const { id } of entryIds) {
      const e = await this.prisma.entry.findUnique({ where: { id }, select: { data: true, seo: true, updatedAt: true } });
      if (!e) continue;
      const data = replaceLinksInJson(e.data, links);
      const seo = replaceLinksInJson(e.seo, links);
      if (data === undefined && seo === undefined) continue;
      await this.prisma.entry.update({
        where: { id },
        data: {
          ...(data !== undefined ? { data: data as Prisma.InputJsonValue } : {}),
          ...(seo !== undefined ? { seo: seo as Prisma.InputJsonValue } : {}),
          updatedAt: e.updatedAt,
        },
      });
      entries++;
    }

    const versionIds = await this.prisma.$queryRaw<{ id: number }[]>`
      SELECT id FROM entry_versions WHERE data::text LIKE ANY(${patterns}::text[])`;
    let versions = 0;
    for (const { id } of versionIds) {
      const v = await this.prisma.entryVersion.findUnique({ where: { id }, select: { data: true } });
      const data = v && replaceLinksInJson(v.data, links);
      if (data === undefined || data === null) continue;
      await this.prisma.entryVersion.update({ where: { id }, data: { data: data as Prisma.InputJsonValue } });
      versions++;
    }

    const setting = await this.prisma.setting.findUnique({ where: { id: 1 }, select: { brandLogoUrl: true, seo: true, consent: true } });
    if (setting) {
      const logo = setting.brandLogoUrl ? replaceLinks(setting.brandLogoUrl, links) : setting.brandLogoUrl;
      const seo = replaceLinksInJson(setting.seo, links);
      const consent = replaceLinksInJson(setting.consent, links);
      if (logo !== setting.brandLogoUrl || seo !== undefined || consent !== undefined) {
        await this.prisma.setting.update({
          where: { id: 1 },
          data: {
            ...(logo !== setting.brandLogoUrl ? { brandLogoUrl: logo } : {}),
            ...(seo !== undefined ? { seo: seo as Prisma.InputJsonValue } : {}),
            ...(consent !== undefined ? { consent: consent as Prisma.InputJsonValue } : {}),
          },
        });
        await this.cache.del('seo:settings');
        await this.cache.del('consent:settings');
      }
    }
    return { entries, versions };
  }
}
