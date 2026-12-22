import { mkdtempSync, rmSync, statSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { optimizeImage, readImage } from './image-optimizer';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const sharp = require('sharp');

describe('image optimizer', () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'np-image-')); });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const make = async (name: string) => {
    const path = join(dir, name);
    await sharp({ create: { width: 300, height: 200, channels: 3, background: '#a43' } })
      .toFormat(name.split('.').pop() === 'webp' ? 'webp' : 'png', { quality: 100 }).toFile(path);
    return path;
  };

  it('reports the size and dimensions of a WebP upload as stored, with no sibling', async () => {
    const path = await make('a.webp');
    const out = await optimizeImage(path, 'image/webp');
    expect(out).toMatchObject({ width: 300, height: 200, webpSize: 0 });
    expect(out!.size).toBe(statSync(path).size);
  });

  it('still makes a WebP sibling for other formats', async () => {
    const out = await optimizeImage(await make('a.png'), 'image/png');
    expect(out!.webpSize).toBe(statSync(join(dir, 'a.webp')).size);
  });

  it('reads a complete image, and refuses a cut-off file or a web page', async () => {
    const path = await make('a.png');
    expect(await readImage(path, 'image/png')).toEqual({ size: statSync(path).size, width: 300, height: 200 });
    const cut = join(dir, 'cut.png');
    writeFileSync(cut, require('fs').readFileSync(path).subarray(0, Math.floor(statSync(path).size / 2)));
    expect(await readImage(cut, 'image/png')).toBeNull();
    const page = join(dir, 'page.webp');
    writeFileSync(page, '<html>Not found</html>');
    expect(await readImage(page, 'image/webp')).toBeNull();
    expect(await readImage(path, 'application/pdf')).toBeNull();
  });
});
