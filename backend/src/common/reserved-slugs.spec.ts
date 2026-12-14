import { BadRequestException } from '@nestjs/common';
import { assertSlugNotReserved, normalizeReservedSlugs, reservedSlugsOf } from './reserved-slugs';

describe('reserved slugs', () => {
  it('normalizes: trims, lowercases, drops slashes, blanks and repeats', () => {
    expect(normalizeReservedSlugs([' Blog ', '/contact/', 'blog', ''])).toEqual(['blog', 'contact']);
  });

  it('stores null for an empty list or none', () => {
    expect(normalizeReservedSlugs([])).toBeNull();
    expect(normalizeReservedSlugs(null)).toBeNull();
    expect(normalizeReservedSlugs(undefined)).toBeNull();
  });

  it('refuses things that are not slugs', () => {
    expect(() => normalizeReservedSlugs('blog')).toThrow(BadRequestException);
    expect(() => normalizeReservedSlugs(['a b'])).toThrow(BadRequestException);
    expect(() => normalizeReservedSlugs(['blog/post'])).toThrow(BadRequestException);
    expect(() => normalizeReservedSlugs(Array.from({ length: 201 }, (_, i) => `s${i}`))).toThrow(BadRequestException);
  });

  it('refuses a reserved slug and allows others', () => {
    const ct = { reservedSlugs: ['blog', 'contact'] };
    expect(() => assertSlugNotReserved(ct, 'blog')).toThrow(/reserved/);
    expect(() => assertSlugNotReserved(ct, 'blog-2')).not.toThrow();
    expect(() => assertSlugNotReserved({ reservedSlugs: null }, 'blog')).not.toThrow();
    expect(reservedSlugsOf({ reservedSlugs: 'nope' })).toEqual([]);
  });
});
