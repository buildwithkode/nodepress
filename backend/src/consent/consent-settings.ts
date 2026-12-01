import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AppCacheService } from '../cache/app-cache.service';

/**
 * Cookie consent, stored in `Setting.consent` (row id 1). NodePress doesn't render
 * the website, so the banner is a script the site includes (consent-script.ts):
 * it asks the visitor, remembers the answer in a first-party cookie, and only
 * then loads Google Analytics, Tag Manager and the other scripts listed here.
 */
export const OPTIONAL_CATEGORIES = ['analytics', 'marketing', 'preferences'] as const;
export type OptionalCategory = (typeof OPTIONAL_CATEGORIES)[number];
export const CONSENT_POSITIONS = ['bottom', 'bottom-left', 'center'] as const;

/** Banner wording. Every key is optional per language; missing ones use the defaults below. */
export const CONSENT_TEXT_KEYS = [
  'title', 'message', 'acceptAll', 'rejectAll', 'customize', 'save', 'policyLink',
  'necessaryLabel', 'necessaryDescription',
  'analyticsLabel', 'analyticsDescription',
  'marketingLabel', 'marketingDescription',
  'preferencesLabel', 'preferencesDescription',
] as const;
export type ConsentTextKey = (typeof CONSENT_TEXT_KEYS)[number];
export type ConsentTexts = Partial<Record<ConsentTextKey, string>>;

export const DEFAULT_CONSENT_TEXTS: Record<ConsentTextKey, string> = {
  title: 'We value your privacy',
  message: 'We use cookies to make this site work, to understand how it is used and to improve it. Choose which ones you allow.',
  acceptAll: 'Accept all',
  rejectAll: 'Reject all',
  customize: 'Customize',
  save: 'Save choices',
  policyLink: 'Cookie policy',
  necessaryLabel: 'Necessary',
  necessaryDescription: 'Needed for the site to work, such as remembering this choice. Always on.',
  analyticsLabel: 'Analytics',
  analyticsDescription: 'Help us understand how the site is used, such as which pages people visit.',
  marketingLabel: 'Marketing',
  marketingDescription: 'Used to show relevant ads and to measure campaigns.',
  preferencesLabel: 'Preferences',
  preferencesDescription: 'Remember your settings, such as language or region.',
};

export interface ConsentScript { name: string; src: string; category: OptionalCategory }

export interface ConsentSettings {
  enabled: boolean;
  /** Raised by "Ask everyone again": a stored answer for an older version doesn't count. */
  version: number;
  position: (typeof CONSENT_POSITIONS)[number];
  policyUrl: string | null;
  /** Optional categories shown in the banner (necessary is always there). */
  categories: OptionalCategory[];
  googleAnalyticsId: string | null;
  googleTagManagerId: string | null;
  /** Send Google Consent Mode v2 signals (default denied, updated on the visitor's choice). */
  googleConsentMode: boolean;
  scripts: ConsentScript[];
  /** Wording per content language. */
  texts: Record<string, ConsentTexts>;
}

export const DEFAULT_CONSENT: ConsentSettings = {
  enabled: false,
  version: 1,
  position: 'bottom',
  policyUrl: null,
  categories: ['analytics', 'marketing'],
  googleAnalyticsId: null,
  googleTagManagerId: null,
  googleConsentMode: true,
  scripts: [],
  texts: {},
};

const GA_ID = /^G-[A-Z0-9]{4,20}$/;
const GTM_ID = /^GTM-[A-Z0-9]{4,12}$/;
const LOCALE = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;
const MAX_SCRIPTS = 20;
const MAX_LOCALES = 30;

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

const text = (v: unknown, field: string, max: number): string | null => {
  if (v === undefined || v === null) return null;
  if (typeof v !== 'string') throw new BadRequestException(`${field} must be a string`);
  const t = v.trim();
  if (t.length > max) throw new BadRequestException(`${field} must be at most ${max} characters`);
  return t || null;
};

const webUrl = (v: string | null, field: string, httpsOnly = false): string | null => {
  if (!v) return null;
  let url: URL;
  try { url = new URL(v); } catch { throw new BadRequestException(`${field} must be a full web address`); }
  if (url.protocol !== 'https:' && (httpsOnly || url.protocol !== 'http:')) {
    throw new BadRequestException(`${field} must start with ${httpsOnly ? 'https://' : 'http:// or https://'}`);
  }
  return url.toString();
};

/** Checks settings from the admin (any subset of keys) and merges them into `current`. `version` can't be set here. */
export function normalizeConsentSettings(input: unknown, current: ConsentSettings = DEFAULT_CONSENT): ConsentSettings {
  if (!isObject(input)) throw new BadRequestException('Cookie consent settings must be an object');
  const next: ConsentSettings = { ...current };
  if ('enabled' in input) {
    if (typeof input.enabled !== 'boolean') throw new BadRequestException('enabled must be true or false');
    next.enabled = input.enabled;
  }
  if ('googleConsentMode' in input) {
    if (typeof input.googleConsentMode !== 'boolean') throw new BadRequestException('googleConsentMode must be true or false');
    next.googleConsentMode = input.googleConsentMode;
  }
  if ('position' in input) {
    if (!(CONSENT_POSITIONS as readonly unknown[]).includes(input.position)) throw new BadRequestException(`position must be one of ${CONSENT_POSITIONS.join(', ')}`);
    next.position = input.position as ConsentSettings['position'];
  }
  if ('policyUrl' in input) {
    const v = text(input.policyUrl, 'policyUrl', 2048);
    // A full address, or a path on the site ("/privacy").
    next.policyUrl = v && v.startsWith('/') && !v.startsWith('//') ? v : webUrl(v, 'policyUrl');
  }
  if ('googleAnalyticsId' in input) {
    const v = text(input.googleAnalyticsId, 'googleAnalyticsId', 30)?.toUpperCase() ?? null;
    if (v && !GA_ID.test(v)) throw new BadRequestException('googleAnalyticsId must look like G-XXXXXXXXXX');
    next.googleAnalyticsId = v;
  }
  if ('googleTagManagerId' in input) {
    const v = text(input.googleTagManagerId, 'googleTagManagerId', 20)?.toUpperCase() ?? null;
    if (v && !GTM_ID.test(v)) throw new BadRequestException('googleTagManagerId must look like GTM-XXXXXXX');
    next.googleTagManagerId = v;
  }
  if ('categories' in input) {
    if (!Array.isArray(input.categories) || input.categories.some((c) => !(OPTIONAL_CATEGORIES as readonly unknown[]).includes(c))) {
      throw new BadRequestException(`categories must be a list of ${OPTIONAL_CATEGORIES.join(', ')}`);
    }
    // Stored in the canonical order, once each.
    next.categories = OPTIONAL_CATEGORIES.filter((c) => (input.categories as unknown[]).includes(c));
  }
  if ('scripts' in input) {
    const list = input.scripts ?? [];
    if (!Array.isArray(list)) throw new BadRequestException('scripts must be a list');
    if (list.length > MAX_SCRIPTS) throw new BadRequestException(`scripts can hold at most ${MAX_SCRIPTS} entries`);
    next.scripts = list.map((s, i) => {
      if (!isObject(s)) throw new BadRequestException(`scripts[${i}] must be an object`);
      const name = text(s.name, `scripts[${i}].name`, 100);
      const src = webUrl(text(s.src, `scripts[${i}].src`, 2048), `scripts[${i}].src`, true);
      if (!name || !src) throw new BadRequestException(`scripts[${i}] needs a name and an https:// address`);
      if (!(OPTIONAL_CATEGORIES as readonly unknown[]).includes(s.category)) {
        throw new BadRequestException(`scripts[${i}].category must be one of ${OPTIONAL_CATEGORIES.join(', ')}`);
      }
      return { name, src, category: s.category as OptionalCategory };
    });
  }
  if ('texts' in input) {
    const t = input.texts ?? {};
    if (!isObject(t)) throw new BadRequestException('texts must be an object keyed by language code');
    const locales = Object.keys(t);
    if (locales.length > MAX_LOCALES) throw new BadRequestException(`texts can hold at most ${MAX_LOCALES} languages`);
    const out: Record<string, ConsentTexts> = {};
    for (const locale of locales) {
      if (!LOCALE.test(locale)) throw new BadRequestException(`texts: "${locale.slice(0, 20)}" is not a language code`);
      const entry = t[locale];
      if (!isObject(entry)) throw new BadRequestException(`texts.${locale} must be an object`);
      const clean: ConsentTexts = {};
      for (const key of Object.keys(entry)) {
        if (!(CONSENT_TEXT_KEYS as readonly string[]).includes(key)) throw new BadRequestException(`texts.${locale}: unknown key "${key.slice(0, 40)}"`);
        const v = text(entry[key], `texts.${locale}.${key}`, key === 'message' ? 1000 : 300);
        if (v) clean[key as ConsentTextKey] = v;
      }
      if (Object.keys(clean).length) out[locale] = clean;
    }
    next.texts = out;
  }
  return next;
}

/** Reads stored JSON leniently: anything invalid falls back to the default for that key. */
export function readConsentSettings(raw: unknown): ConsentSettings {
  if (!isObject(raw)) return { ...DEFAULT_CONSENT };
  let out: ConsentSettings = { ...DEFAULT_CONSENT };
  for (const key of Object.keys(DEFAULT_CONSENT) as Array<keyof ConsentSettings>) {
    if (key === 'version' || !(key in raw)) continue;
    try {
      out = normalizeConsentSettings({ [key]: raw[key] }, out);
    } catch { /* keep the default */ }
  }
  const v = Number(raw.version);
  out.version = Number.isInteger(v) && v > 0 ? v : 1;
  return out;
}

/** The wording for one language: its own texts, then the default language's, then the built-in English. */
export function textsFor(settings: ConsentSettings, locale: string, defaultLocale: string): Record<ConsentTextKey, string> {
  const base = locale.split('-')[0];
  return { ...DEFAULT_CONSENT_TEXTS, ...settings.texts[defaultLocale], ...settings.texts[base], ...settings.texts[locale] };
}

/** What a website gets: everything the banner needs, nothing else. */
export interface PublicConsentConfig {
  enabled: boolean;
  version: number;
  position: ConsentSettings['position'];
  policyUrl: string | null;
  categories: OptionalCategory[];
  googleAnalyticsId: string | null;
  googleTagManagerId: string | null;
  googleConsentMode: boolean;
  scripts: ConsentScript[];
  defaultLocale: string;
  /** Wording per language (defaults filled in), for every content language plus any with texts. */
  texts: Record<string, Record<ConsentTextKey, string>>;
  color: string;
}

const CACHE_KEY = 'consent:settings';
const CACHE_TTL = 60_000;

@Injectable()
export class ConsentSettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: AppCacheService,
  ) {}

  private async row() {
    return this.prisma.setting.findUnique({ where: { id: 1 }, select: { consent: true, locales: true, defaultLocale: true, brandColor: true } });
  }

  async get(): Promise<ConsentSettings> {
    return readConsentSettings((await this.row())?.consent);
  }

  /** Cached for 60 s; every write clears it. */
  async publicConfig(): Promise<PublicConsentConfig> {
    const cached = await this.cache.get<PublicConsentConfig>(CACHE_KEY);
    if (cached) return cached;
    const row = await this.row();
    const s = readConsentSettings(row?.consent);
    const defaultLocale = row?.defaultLocale ?? 'en';
    const locales = new Set<string>([defaultLocale, ...(Array.isArray(row?.locales) ? (row!.locales as string[]) : []), ...Object.keys(s.texts)]);
    const config: PublicConsentConfig = {
      enabled: s.enabled,
      version: s.version,
      position: s.position,
      policyUrl: s.policyUrl,
      categories: s.categories,
      googleAnalyticsId: s.googleAnalyticsId,
      googleTagManagerId: s.googleTagManagerId,
      googleConsentMode: s.googleConsentMode,
      scripts: s.scripts,
      defaultLocale,
      texts: Object.fromEntries([...locales].map((l) => [l, textsFor(s, l, defaultLocale)])),
      color: row?.brandColor ?? '#4f46e5',
    };
    await this.cache.set(CACHE_KEY, config, CACHE_TTL);
    return config;
  }

  private async save(next: ConsentSettings): Promise<ConsentSettings> {
    await this.prisma.setting.update({ where: { id: 1 }, data: { consent: next as any } });
    await this.cache.del(CACHE_KEY);
    return next;
  }

  async update(input: unknown): Promise<ConsentSettings> {
    return this.save(normalizeConsentSettings(input, await this.get()));
  }

  /** "Ask everyone again": every stored answer is for an older version now. */
  async renew(): Promise<ConsentSettings> {
    const current = await this.get();
    return this.save({ ...current, version: current.version + 1 });
  }

  /** Site import: replaces everything but keeps this site's version (the visitors are this site's). */
  async replace(input: unknown): Promise<ConsentSettings> {
    const current = await this.get();
    const next = normalizeConsentSettings(input, DEFAULT_CONSENT);
    return this.save({ ...next, version: current.version });
  }
}
