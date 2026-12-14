import { isOnStorage, isSafeMediaName, localUploadName, originOf, replaceLinks, replaceLinksInJson } from './media-move';

const R2 = 'https://pub-abc.r2.dev';
const LOCAL = 'https://cms.example.com/uploads';
const links = new Map([
  [`${R2}/1-aa.jpg`, `${LOCAL}/1-aa.jpg`],
  [`${R2}/1-aa.webp`, `${LOCAL}/1-aa.webp`],
]);

describe('media move helpers', () => {
  describe('replaceLinks', () => {
    it('replaces a whole link wherever it appears', () => {
      expect(replaceLinks(`"${R2}/1-aa.jpg"`, links)).toBe(`"${LOCAL}/1-aa.jpg"`);
      expect(replaceLinks(`<img src="${R2}/1-aa.webp" alt="x">`, links)).toBe(`<img src="${LOCAL}/1-aa.webp" alt="x">`);
    });

    it('keeps a query string or fragment after the link', () => {
      expect(replaceLinks(`${R2}/1-aa.jpg?w=400#top`, links)).toBe(`${LOCAL}/1-aa.jpg?w=400#top`);
    });

    it('leaves longer names and deeper paths alone', () => {
      const text = `${R2}/1-aa.jpg2 ${R2}/1-aa.jpg/x ${R2}/1-aa.jpgx`;
      expect(replaceLinks(text, links)).toBe(text);
    });

    it('replaces every occurrence and returns the same string when nothing matched', () => {
      expect(replaceLinks(`${R2}/1-aa.jpg ${R2}/1-aa.jpg`, links)).toBe(`${LOCAL}/1-aa.jpg ${LOCAL}/1-aa.jpg`);
      const untouched = 'no links here';
      expect(replaceLinks(untouched, links)).toBe(untouched);
    });

    it('prefers the longest old link when one is a prefix of another', () => {
      const prefixed = new Map([['https://a.test/x', 'L1'], ['https://a.test/x.jpg', 'L2']]);
      expect(replaceLinks('https://a.test/x.jpg https://a.test/x', prefixed)).toBe('L2 L1');
    });

    it('treats regex characters in links literally', () => {
      const odd = new Map([['https://a.test/a+(1).jpg', 'NEW']]);
      expect(replaceLinks('https://a.test/a+(1).jpg https://a.test/aa(1).jpg', odd)).toBe('NEW https://a.test/aa(1).jpg');
    });
  });

  describe('replaceLinksInJson', () => {
    it('rewrites nested values and rich text, and reports no change as undefined', () => {
      const data = { hero: { image: { url: `${R2}/1-aa.jpg`, alt: 'a' } }, body: `<p><img src="${R2}/1-aa.webp"></p>`, n: 1 };
      expect(replaceLinksInJson(data, links)).toEqual({
        hero: { image: { url: `${LOCAL}/1-aa.jpg`, alt: 'a' } }, body: `<p><img src="${LOCAL}/1-aa.webp"></p>`, n: 1,
      });
      expect(replaceLinksInJson({ a: 'b' }, links)).toBeUndefined();
      expect(replaceLinksInJson(null, links)).toBeUndefined();
    });
  });

  it('isOnStorage compares both links with what the storage would give', () => {
    const urlFor = (n: string) => `${LOCAL}/${n}`;
    const m = { filename: '1-aa.jpg', webpFilename: '1-aa.webp', url: `${LOCAL}/1-aa.jpg`, webpUrl: `${LOCAL}/1-aa.webp` };
    expect(isOnStorage(m, urlFor)).toBe(true);
    expect(isOnStorage({ ...m, webpUrl: `${R2}/1-aa.webp` }, urlFor)).toBe(false);
    expect(isOnStorage({ ...m, url: `${R2}/1-aa.jpg` }, urlFor)).toBe(false);
    expect(isOnStorage({ ...m, webpFilename: null, webpUrl: null }, urlFor)).toBe(true);
  });

  it('isSafeMediaName refuses paths and dot names', () => {
    expect(isSafeMediaName('1793597676564-2e15bbded701b869.jpg')).toBe(true);
    for (const bad of ['../x.jpg', 'a/b.jpg', '.env', 'a..b', '', null, 'a\\b', 'x'.repeat(300)]) {
      expect(isSafeMediaName(bad as any)).toBe(false);
    }
  });

  it('originOf and localUploadName read stored links', () => {
    expect(originOf(`${R2}/1-aa.jpg`)).toBe(R2);
    expect(originOf('not a url')).toBe('(unknown)');
    expect(localUploadName('http://old-host:3000/uploads/1-aa.jpg', '1-aa.jpg')).toBe(true);
    expect(localUploadName(`${R2}/1-aa.jpg`, '1-aa.jpg')).toBe(false);
    expect(localUploadName('http://h/uploads/1-aa.jpg', 'other.jpg')).toBe(false);
  });
});

describe('locate', () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { locate, adapterAt } = require('./media-storages') as typeof import('./media-storages');
  const local = { getUrl: (n: string) => `http://localhost:3000/uploads/${n}` } as any;
  const cloudAdapter = { getUrl: (n: string) => `https://pub.r2.dev/${n}` } as any;
  const withCloud = { local, cloud: { driver: 'r2' as const, adapter: cloudAdapter }, uploadsTo: 'local' as const };
  const file = (url: string, webpUrl: string | null = null) => ({ filename: 'a.jpg', webpFilename: webpUrl ? 'a.webp' : null, url, webpUrl });

  it('finds files on this server, in the cloud storage, and elsewhere', () => {
    expect(locate(file('http://localhost:3000/uploads/a.jpg', 'http://localhost:3000/uploads/a.webp'), withCloud)).toBe('local');
    expect(locate(file('https://pub.r2.dev/a.jpg', 'https://pub.r2.dev/a.webp'), withCloud)).toBe('cloud');
    expect(locate(file('https://old-bucket.example.com/a.jpg'), withCloud)).toBe('other');
    // Half moved (the WebP copy is still elsewhere) counts as elsewhere, so a move finishes it.
    expect(locate(file('https://pub.r2.dev/a.jpg', 'http://localhost:3000/uploads/a.webp'), withCloud)).toBe('other');
    // Without cloud storage a cloud link is just another host.
    expect(locate(file('https://pub.r2.dev/a.jpg'), { local, cloud: null, uploadsTo: 'local' })).toBe('other');
  });

  it('only hands out adapters this server manages', () => {
    expect(adapterAt('local', withCloud)).toBe(local);
    expect(adapterAt('cloud', withCloud)).toBe(cloudAdapter);
    expect(adapterAt('other', withCloud)).toBeNull();
  });
});
