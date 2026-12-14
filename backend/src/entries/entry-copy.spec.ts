import { copyOfEntry } from './entry-copy';

const schema: any[] = [
  { name: 'title', type: 'text' },
  { name: 'body', type: 'richtext' },
];

describe('copyOfEntry()', () => {
  it('adds (Copy) to the title and the SEO titles, and drops the page path and canonical address', () => {
    const out = copyOfEntry(
      { title: 'About', body: '<p>x</p>' },
      { title: 'About us', ogTitle: 'About', description: 'd', path: '/about-us', canonical: 'https://x/about-us' },
      schema,
    );
    expect(out.data).toEqual({ title: 'About (Copy)', body: '<p>x</p>' });
    expect(out.seo).toEqual({ title: 'About us (Copy)', ogTitle: 'About (Copy)', description: 'd' });
  });

  it('a copy of a copy keeps one (Copy)', () => {
    expect(copyOfEntry({ title: 'About (Copy)' }, null, schema).data.title).toBe('About (Copy)');
  });

  it('uses name, heading or label when there is no title, and only text fields', () => {
    expect(copyOfEntry({ name: 'Ann' }, null, [{ name: 'name', type: 'text' }] as any).data.name).toBe('Ann (Copy)');
    expect(copyOfEntry({ title: 'T' }, null, [{ name: 'title', type: 'select' }] as any).data.title).toBe('T');
  });

  it('leaves the title when (Copy) would pass its maxLength', () => {
    const s: any[] = [{ name: 'title', type: 'text', options: { maxLength: 8 } }];
    expect(copyOfEntry({ title: 'Abc' }, null, s).data.title).toBe('Abc');
  });

  it('does not change the original objects', () => {
    const data = { title: 'A' };
    const seo = { path: '/a' };
    copyOfEntry(data, seo, schema);
    expect(data).toEqual({ title: 'A' });
    expect(seo).toEqual({ path: '/a' });
  });
});
