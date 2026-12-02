import { BadRequestException } from '@nestjs/common';
import { entryPath, entryUrl, normalizeUrlPattern, pagePathOf } from './entry-url';

describe('normalizeUrlPattern', () => {
  it('keeps paths and http(s) URLs with known placeholders; blank clears', () => {
    expect(normalizeUrlPattern(' /blog/{slug} ')).toBe('/blog/{slug}');
    expect(normalizeUrlPattern('{localePrefix}/blog/{slug}')).toBe('{localePrefix}/blog/{slug}');
    expect(normalizeUrlPattern('https://shop.example/p/{locale}/{slug}')).toBe('https://shop.example/p/{locale}/{slug}');
    expect(normalizeUrlPattern('/about')).toBe('/about');
    expect(normalizeUrlPattern('')).toBeNull();
    expect(normalizeUrlPattern(null)).toBeNull();
  });

  it.each([
    ['blog/{slug}'], ['/blog/{id}'], ['/blog/{slug}?x=1'], ['https://{slug}.example/'], ['ftp://x/{slug}'], ['/a b/{slug}'], [`/${'a'.repeat(600)}`],
  ])('refuses %s', (p) => {
    expect(() => normalizeUrlPattern(p)).toThrow(BadRequestException);
  });
});

describe('entryPath / entryUrl', () => {
  const ct = (extra = {}) => ({ name: 'blog_post', ...extra });

  it('fills the pattern; {localePrefix} is empty for the default language', () => {
    const c = ct({ urlPattern: '{localePrefix}/articles/{slug}' });
    expect(entryPath(c, 'hello', 'en', 'en')).toBe('/articles/hello');
    expect(entryPath(c, 'bonjour', 'fr', 'en')).toBe('/fr/articles/bonjour');
    expect(entryPath(ct({ urlPattern: '/{locale}/{slug}' }), 'x', 'pt-BR', 'en')).toBe('/pt-BR/x');
  });

  it('absolute patterns give full URLs; paths go on the website address', () => {
    expect(entryUrl('https://site.example/', ct({ urlPattern: '/b/{slug}' }), 'x', 'en', 'en')).toBe('https://site.example/b/x');
    expect(entryUrl('https://site.example', ct({ urlPattern: 'https://shop.example/p/{slug}' }), 'x', 'en', 'en')).toBe('https://shop.example/p/x');
  });

  it('without a pattern: previewUrl path with {slug}, else /{type}/{slug}', () => {
    expect(entryPath(ct({ previewUrl: 'https://s.example/news/{slug}' }), 'x', 'en', 'en')).toBe('/news/x');
    expect(entryPath(ct({ previewUrl: 'https://s.example/api/draft?token={token}&slug={slug}' }), 'x', 'de', 'en')).toBe('/de/blog-post/x');
    expect(entryPath(ct(), 'x', 'en', 'en')).toBe('/blog-post/x');
  });
});

describe('page path set on the entry (seo.path)', () => {
  const blog = { name: 'blog_post', urlPattern: '/blog/{slug}' };

  it('wins over the URL pattern and the default, and follows the website address', () => {
    expect(entryPath(blog, 'home', 'en', 'en', { path: '/' })).toBe('/');
    expect(entryPath(blog, 'about', 'fr', 'en', { path: '/a-propos' })).toBe('/a-propos');
    expect(entryUrl('https://www.example.com/', blog, 'about', 'en', 'en', { path: '/about-us' })).toBe('https://www.example.com/about-us');
    expect(entryUrl('https://new.example.com', blog, 'about', 'en', 'en', { path: '/about-us' })).toBe('https://new.example.com/about-us');
  });

  it('is ignored when empty or not a plain path', () => {
    expect(entryPath(blog, 'x', 'en', 'en', { path: '' })).toBe('/blog/x');
    expect(entryPath(blog, 'x', 'en', 'en', { title: 'T' })).toBe('/blog/x');
    expect(entryPath(blog, 'x', 'en', 'en', null)).toBe('/blog/x');
    for (const bad of ['about', 'https://evil.example/x', '/a b', '/a?b=1', '/a#top', 42]) {
      expect(pagePathOf({ path: bad })).toBeNull();
    }
    expect(pagePathOf({ path: '  /about-us ' })).toBe('/about-us');
  });
});
