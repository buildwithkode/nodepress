import { SeoService } from './seo.service';
import { PrismaService } from '../prisma/prisma.service';
import { SeoSettingsService } from './seo-settings';

// ── Mocks ─────────────────────────────────────────────────────────────────────

const mockPrisma = {
  contentType: { findMany: jest.fn() },
  entry: { findMany: jest.fn() },
};
const mockSettings = { context: jest.fn() };

const type = (id: number, name: string, extra: Record<string, unknown> = {}) =>
  ({ id, name, allowedMethods: null, urlPattern: null, previewUrl: null, inSitemap: true, ...extra });

const makeEntry = (slug: string, seo: any = null, contentTypeId = 1, locale = 'en') => ({
  slug,
  locale,
  updatedAt: new Date('2026-01-01T00:00:00Z'),
  seo,
  contentTypeId,
});

describe('SeoService', () => {
  let service: SeoService;

  beforeEach(() => {
    jest.clearAllMocks();
    mockSettings.context.mockResolvedValue({ websiteUrl: 'https://example.com', defaultLocale: 'en', settings: {} });
    service = new SeoService(mockPrisma as unknown as PrismaService, mockSettings as unknown as SeoSettingsService);
  });

  describe('generateSitemap', () => {
    it('excludes entries flagged seo.noIndex or seo.noSitemap', async () => {
      mockPrisma.contentType.findMany.mockResolvedValue([type(1, 'blog')]);
      mockPrisma.entry.findMany.mockResolvedValue([
        makeEntry('indexed-post'),
        makeEntry('hidden-post', { noIndex: true }),
        makeEntry('unlisted-post', { noSitemap: true }),
        makeEntry('also-indexed', { title: 'Has SEO but not noindex' }),
      ]);

      const xml = await service.generateSitemap();

      expect(xml).toContain('https://example.com/blog/indexed-post');
      expect(xml).toContain('https://example.com/blog/also-indexed');
      expect(xml).not.toContain('hidden-post');
      expect(xml).not.toContain('unlisted-post');
    });

    it('includes the homepage and one list page per type without a URL pattern', async () => {
      mockPrisma.contentType.findMany.mockResolvedValue([type(1, 'blog'), type(2, 'pages'), type(3, 'news', { urlPattern: '/n/{slug}' })]);
      mockPrisma.entry.findMany.mockResolvedValue([]);

      const xml = await service.generateSitemap();

      expect(xml).toContain('<loc>https://example.com/</loc>');
      expect(xml).toContain('<loc>https://example.com/blog</loc>');
      expect(xml).toContain('<loc>https://example.com/pages</loc>');
      expect(xml).not.toContain('<loc>https://example.com/news</loc>');
    });

    it('leaves out content types the public API does not serve, and inSitemap=false types', async () => {
      mockPrisma.contentType.findMany.mockResolvedValue([
        type(1, 'blog'),
        type(2, 'orders', { allowedMethods: [] }),
        type(3, 'events', { allowedMethods: ['read'] }),
        type(4, 'testimonials', { inSitemap: false }),
      ]);
      mockPrisma.entry.findMany.mockResolvedValue([makeEntry('hello', null, 1), makeEntry('launch', null, 3)]);

      const xml = await service.generateSitemap();

      expect(mockPrisma.entry.findMany).toHaveBeenCalledWith(expect.objectContaining({
        where: expect.objectContaining({ contentTypeId: { in: [1, 3] } }),
      }));
      expect(xml).toContain('https://example.com/blog/hello');
      expect(xml).not.toContain('orders');
      expect(xml).not.toContain('testimonials');
      // Readable one by one but not listable: entries stay, the list page goes.
      expect(xml).toContain('https://example.com/events/launch');
      expect(xml).not.toContain('<loc>https://example.com/events</loc>');
    });

    it('builds addresses from the URL pattern and links translations (hreflang)', async () => {
      mockPrisma.contentType.findMany.mockResolvedValue([type(1, 'blog_post', { urlPattern: '{localePrefix}/articles/{slug}' })]);
      mockPrisma.entry.findMany.mockResolvedValue([makeEntry('hello', null, 1, 'fr'), makeEntry('hello', null, 1, 'en')]);

      const xml = await service.generateSitemap();

      expect(xml).toContain('<loc>https://example.com/articles/hello</loc>');
      expect(xml).toContain('<loc>https://example.com/fr/articles/hello</loc>');
      expect(xml).toContain('<xhtml:link rel="alternate" hreflang="fr" href="https://example.com/fr/articles/hello"/>');
      expect(xml).toContain('<xhtml:link rel="alternate" hreflang="x-default" href="https://example.com/articles/hello"/>');
    });

    it('one address for translations when the pattern has no language: the default language wins', async () => {
      mockPrisma.contentType.findMany.mockResolvedValue([type(1, 'page', { urlPattern: '/{slug}' })]);
      mockPrisma.entry.findMany.mockResolvedValue([makeEntry('about', null, 1, 'fr'), makeEntry('about', null, 1, 'en')]);

      const xml = await service.generateSitemap();

      expect(xml.match(/<loc>https:\/\/example.com\/about<\/loc>/g)).toHaveLength(1);
      expect(xml).not.toContain('hreflang');
    });
  });

  describe('generateRobots', () => {
    it('allows all crawlers and links the sitemap on the website address', async () => {
      const robots = await service.generateRobots();
      expect(robots).toContain('User-agent: *');
      expect(robots).toContain('Sitemap: https://example.com/sitemap.xml');
    });
  });
});
