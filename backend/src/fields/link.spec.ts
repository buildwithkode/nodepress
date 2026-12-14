import { UnprocessableEntityException } from '@nestjs/common';
import { DataValidator } from './data.validator';
import { linkUrlError, linkValueErrors } from './link';

describe('link URLs', () => {
  it.each([
    'https://example.com/a?b=1#c', 'http://x.test', '/about', '/', '#faq', '?q=1', 'contact',
    'mailto:hello@example.com', 'tel:+911234567890', 'sms:+1555', 'HTTPS://EXAMPLE.COM',
  ])('accepts %s', (url) => expect(linkUrlError(url)).toBeNull());

  it.each([
    ['', 'empty'], ['   ', 'empty'], ['javascript:alert(1)', 'javascript:'], ['JavaScript:alert(1)', 'javascript:'],
    [' javascript:alert(1)', 'javascript:'], ['data:text/html,<b>x', 'data:'], ['vbscript:x', 'vbscript:'],
    ['java\tscript:alert(1)', 'control'], ['/\\evil.example', 'backslash'], ['x'.repeat(2049), 'at most'],
  ])('refuses %j', (url, reason) => expect(linkUrlError(url)).toContain(reason));
});

describe('link values', () => {
  it('takes url, title and target', () => {
    expect(linkValueErrors({ url: '/a', title: 'A', target: '_blank' }, 'cta')).toEqual([]);
    expect(linkValueErrors({ url: '/a', target: '' }, 'cta')).toEqual([]);
    expect(linkValueErrors({ url: '/a', title: null, target: null }, 'cta')).toEqual([]);
  });

  it('names what is wrong', () => {
    expect(linkValueErrors('/a', 'cta')).toEqual(['cta: must be a { url, title, target } object']);
    expect(linkValueErrors([], 'cta')).toEqual(['cta: must be a { url, title, target } object']);
    expect(linkValueErrors({ title: 'A' }, 'cta')).toEqual(['cta.url: must be a string']);
    expect(linkValueErrors({ url: '/a', target: '_self' }, 'cta')).toEqual(['cta.target: must be "_blank" or empty']);
    expect(linkValueErrors({ url: '/a', rel: 'x' }, 'cta')).toEqual(['cta.rel: unknown key (a link has url, title and target)']);
    expect(linkValueErrors({ url: '/a', title: 5 }, 'cta')).toEqual(['cta.title: must be a string']);
  });

  it('is checked by the data validator, nested too', () => {
    const v = new DataValidator();
    const schema: any = [
      { name: 'cta', type: 'link', required: true },
      { name: 'items', type: 'repeater', options: { subFields: [{ name: 'link', type: 'link' }] } },
    ];
    expect(() => v.validate({ cta: { url: '/book', title: 'Book' }, items: [{ link: { url: 'https://x.test', target: '_blank' } }] }, schema)).not.toThrow();
    try {
      v.validate({ items: [{ link: { url: 'javascript:alert(1)' } }] }, schema);
      fail('expected errors');
    } catch (err) {
      expect(err).toBeInstanceOf(UnprocessableEntityException);
      const errors = ((err as UnprocessableEntityException).getResponse() as any).errors.join('\n');
      expect(errors).toContain('cta: required');
      expect(errors).toContain('items[0].link.url: must be a web address');
    }
  });
});
