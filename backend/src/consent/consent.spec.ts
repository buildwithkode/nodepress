import { BadRequestException } from '@nestjs/common';
import {
  DEFAULT_CONSENT, DEFAULT_CONSENT_TEXTS, normalizeConsentSettings, readConsentSettings, textsFor, ConsentSettingsService,
} from './consent-settings';
import { consentScript } from './consent-script';

describe('cookie consent settings', () => {
  it('accepts a full, valid set and stores categories in order', () => {
    const s = normalizeConsentSettings({
      enabled: true,
      position: 'center',
      policyUrl: '/privacy',
      categories: ['marketing', 'analytics', 'marketing'],
      googleAnalyticsId: 'g-abc1234',
      googleTagManagerId: 'GTM-K9X2',
      googleConsentMode: false,
      scripts: [{ name: 'Hotjar', src: 'https://static.hotjar.com/c/hotjar.js', category: 'analytics' }],
      texts: { en: { title: '  Cookies  ', message: '' }, hi: { acceptAll: 'सभी स्वीकारें' } },
    });
    expect(s).toMatchObject({
      enabled: true, position: 'center', policyUrl: '/privacy', categories: ['analytics', 'marketing'],
      googleAnalyticsId: 'G-ABC1234', googleTagManagerId: 'GTM-K9X2', googleConsentMode: false, version: 1,
    });
    expect(s.scripts).toHaveLength(1);
    // Empty values are dropped, the rest trimmed.
    expect(s.texts).toEqual({ en: { title: 'Cookies' }, hi: { acceptAll: 'सभी स्वीकारें' } });
  });

  it('merges a partial update and never takes the version from input', () => {
    const current = { ...DEFAULT_CONSENT, enabled: true, version: 4, googleAnalyticsId: 'G-AAAA1111' };
    const s = normalizeConsentSettings({ googleTagManagerId: 'GTM-ABCD', version: 99 }, current);
    expect(s).toMatchObject({ enabled: true, version: 4, googleAnalyticsId: 'G-AAAA1111', googleTagManagerId: 'GTM-ABCD' });
  });

  it.each([
    [{ googleAnalyticsId: 'UA-12345-1' }, /G-XXXX/],
    [{ googleTagManagerId: 'gtm' }, /GTM-XXXX/],
    [{ position: 'top' }, /position/],
    [{ categories: ['necessary'] }, /categories/],
    [{ policyUrl: 'javascript:alert(1)' }, /policyUrl/],
    [{ policyUrl: '//evil.example' }, /policyUrl/],
    [{ scripts: [{ name: 'x', src: 'http://plain.example/x.js', category: 'analytics' }] }, /https/],
    [{ scripts: [{ name: 'x', src: 'https://a.example/x.js', category: 'necessary' }] }, /category/],
    [{ texts: { 'not a locale': {} } }, /language code/],
    [{ texts: { en: { banner: 'x' } } }, /unknown key/],
    [{ enabled: 'yes' }, /enabled/],
  ])('refuses %j', (input, message) => {
    expect(() => normalizeConsentSettings(input)).toThrow(BadRequestException);
    expect(() => normalizeConsentSettings(input)).toThrow(message);
  });

  it('reads stored JSON leniently', () => {
    expect(readConsentSettings(null)).toEqual(DEFAULT_CONSENT);
    const s = readConsentSettings({ enabled: true, version: 3, position: 'sideways', googleAnalyticsId: 'G-OKAY1234', extra: 1 });
    expect(s).toMatchObject({ enabled: true, version: 3, position: 'bottom', googleAnalyticsId: 'G-OKAY1234' });
    expect(readConsentSettings({ version: -2 }).version).toBe(1);
  });

  it('picks wording: the language, its base language, the default language, then built-in English', () => {
    const s = { ...DEFAULT_CONSENT, texts: { en: { title: 'EN title', message: 'EN message' }, pt: { title: 'PT title' }, 'pt-BR': { acceptAll: 'Aceitar' } } };
    expect(textsFor(s, 'pt-BR', 'en')).toMatchObject({ title: 'PT title', message: 'EN message', acceptAll: 'Aceitar', rejectAll: DEFAULT_CONSENT_TEXTS.rejectAll });
    expect(textsFor(s, 'fr', 'en').title).toBe('EN title');
  });
});

describe('ConsentSettingsService', () => {
  const store: { consent: unknown } = { consent: null };
  const prisma = {
    setting: {
      findUnique: jest.fn(async () => ({ consent: store.consent, locales: ['en', 'hi'], defaultLocale: 'en', brandColor: '#123456' })),
      update: jest.fn(async ({ data }: any) => { store.consent = data.consent; }),
    },
  };
  const cache = { get: jest.fn(async () => null), set: jest.fn(), del: jest.fn() };
  const service = new ConsentSettingsService(prisma as any, cache as any);

  it('renew raises the version, update keeps it, and both clear the cache', async () => {
    await service.update({ enabled: true });
    const renewed = await service.renew();
    expect(renewed.version).toBe(2);
    expect((await service.update({ position: 'center' })).version).toBe(2);
    expect(cache.del).toHaveBeenCalledWith('consent:settings');
  });

  it('import replaces the settings but keeps this site\'s version', async () => {
    const s = await service.replace({ enabled: false, googleAnalyticsId: 'G-NEWSITE1', version: 9 });
    expect(s).toMatchObject({ enabled: false, googleAnalyticsId: 'G-NEWSITE1', version: 2, position: 'bottom' });
  });

  it('public config has wording for every content language and the brand colour', async () => {
    await service.update({ texts: { hi: { title: 'गोपनीयता' } } });
    const c = await service.publicConfig();
    expect(Object.keys(c.texts).sort()).toEqual(['en', 'hi']);
    expect(c.texts.hi.title).toBe('गोपनीयता');
    expect(c.texts.hi.acceptAll).toBe(DEFAULT_CONSENT_TEXTS.acceptAll);
    expect(c.color).toBe('#123456');
  });
});

describe('consentScript', () => {
  const config = {
    ...DEFAULT_CONSENT, enabled: true, defaultLocale: 'en', color: '#4f46e5',
    texts: { en: { ...DEFAULT_CONSENT_TEXTS, title: '</script><script>alert(1)</script>' } },
  };

  it('is one valid script that calls the banner with the settings', () => {
    const src = consentScript(config, { preview: false, locale: null });
    expect(() => new Function(src)).not.toThrow();
    expect(src).toContain('np_consent');
  });

  it('can never close its own <script> tag from a setting', () => {
    const src = consentScript(config, { preview: false, locale: null });
    expect(src).not.toContain('</script>');
    expect(src).toContain('\\u003c/script>');
  });
});
