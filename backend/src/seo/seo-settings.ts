import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AppCacheService } from '../cache/app-cache.service';

/**
 * Site-wide SEO defaults, stored in `Setting.seo` (row id 1):
 *   websiteUrl     the public website ("https://example.com") that page addresses,
 *                  sitemap.xml and canonical links are built on; SITE_URL when unset
 *   defaultImage   share image for pages that have none of their own
 *   titleTemplate  "{title} | Brand" — applied to every page title in the head data
 *   twitterSite    the site's X/Twitter handle ("@brand")
 */
export interface SeoSettings {
  websiteUrl: string | null;
  defaultImage: string | null;
  titleTemplate: string | null;
  twitterSite: string | null;
}

export const EMPTY_SEO_SETTINGS: SeoSettings = { websiteUrl: null, defaultImage: null, titleTemplate: null, twitterSite: null };

const CACHE_KEY = 'seo:settings';
const CACHE_TTL = 60_000;

const str = (v: unknown, field: string, max: number): string | null => {
  if (v === undefined || v === null) return null;
  if (typeof v !== 'string') throw new BadRequestException(`${field} must be a string`);
  const t = v.trim();
  if (t.length > max) throw new BadRequestException(`${field} must be at most ${max} characters`);
  return t || null;
};

const httpUrl = (v: string | null, field: string): string | null => {
  if (!v) return null;
  let url: URL;
  try { url = new URL(v); } catch { throw new BadRequestException(`${field} must be an http(s) URL`); }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new BadRequestException(`${field} must be an http(s) URL`);
  return v;
};

/** Checks a settings object from the admin (any subset) and merges it into `current`. */
export function normalizeSeoSettings(input: unknown, current: SeoSettings = EMPTY_SEO_SETTINGS): SeoSettings {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new BadRequestException('SEO settings must be an object');
  const i = input as Record<string, unknown>;
  const next = { ...current };
  if ('websiteUrl' in i) {
    const v = httpUrl(str(i.websiteUrl, 'websiteUrl', 500), 'websiteUrl');
    next.websiteUrl = v && v.replace(/\/+$/, '');
  }
  if ('defaultImage' in i) {
    const v = str(i.defaultImage, 'defaultImage', 2048);
    // A media URL ("https://…") or a site-relative path ("/og.png").
    if (v && !/^(https?:\/\/|\/)\S+$/i.test(v)) throw new BadRequestException('defaultImage must be a URL or a path starting with /');
    next.defaultImage = v;
  }
  if ('titleTemplate' in i) {
    const v = str(i.titleTemplate, 'titleTemplate', 200);
    if (v && !v.includes('{title}')) throw new BadRequestException('titleTemplate must contain {title}');
    next.titleTemplate = v;
  }
  if ('twitterSite' in i) {
    const v = str(i.twitterSite, 'twitterSite', 50);
    const handle = v && (v.startsWith('@') ? v : `@${v}`);
    if (handle && !/^@\w{1,30}$/.test(handle)) throw new BadRequestException('twitterSite must be an X/Twitter handle such as @brand');
    next.twitterSite = handle;
  }
  return next;
}

/** Reads stored JSON leniently (unknown keys and bad values dropped). */
export function readSeoSettings(raw: unknown): SeoSettings {
  const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const s = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
  return { websiteUrl: s(r.websiteUrl), defaultImage: s(r.defaultImage), titleTemplate: s(r.titleTemplate), twitterSite: s(r.twitterSite) };
}

export interface SeoContext {
  settings: SeoSettings;
  /** settings.websiteUrl, else SITE_URL, else the dev default — no trailing slash. */
  websiteUrl: string;
  defaultLocale: string;
  /** The brand name (Settings → Brand), for og:site_name and {{site.name}}. */
  siteName: string;
}

@Injectable()
export class SeoSettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: AppCacheService,
  ) {}

  /** Settings plus what page addresses are built on. Cached for 60 s; `update` clears it. */
  async context(): Promise<SeoContext> {
    const cached = await this.cache.get<SeoContext>(CACHE_KEY);
    if (cached) return cached;
    const row = await this.prisma.setting.findUnique({ where: { id: 1 }, select: { seo: true, defaultLocale: true, brandName: true } });
    const settings = readSeoSettings(row?.seo);
    const ctx: SeoContext = {
      settings,
      websiteUrl: (settings.websiteUrl ?? process.env.SITE_URL ?? 'http://localhost:5173').replace(/\/+$/, ''),
      defaultLocale: row?.defaultLocale ?? 'en',
      siteName: row?.brandName ?? 'NodePress',
    };
    await this.cache.set(CACHE_KEY, ctx, CACHE_TTL);
    return ctx;
  }

  async get(): Promise<SeoSettings & { envWebsiteUrl: string | null }> {
    const { settings } = await this.context();
    return { ...settings, envWebsiteUrl: process.env.SITE_URL ?? null };
  }

  async update(input: unknown): Promise<SeoSettings> {
    const row = await this.prisma.setting.findUnique({ where: { id: 1 }, select: { seo: true } });
    const next = normalizeSeoSettings(input, readSeoSettings(row?.seo));
    await this.prisma.setting.upsert({
      where: { id: 1 },
      create: { id: 1, seo: next as any },
      update: { seo: next as any },
    });
    await this.cache.del(CACHE_KEY);
    return next;
  }
}
