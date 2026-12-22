import { INestApplication } from '@nestjs/common';
import * as http from 'http';
import { AddressInfo } from 'net';
import { existsSync, readFileSync, unlinkSync } from 'fs';
import { join } from 'path';
import request from 'supertest';
import sharp from 'sharp';
import { cleanDatabase, createTestApp, registerAdmin } from './helpers';
import { PrismaService } from '../src/prisma/prisma.service';
import { MediaMoveService } from '../src/media/media-move.service';

const STORAGE_ENV = [
  'STORAGE_DRIVER', 'STORAGE_S3_BUCKET', 'STORAGE_S3_ACCESS_KEY', 'STORAGE_S3_SECRET_KEY', 'STORAGE_S3_ENDPOINT',
  'STORAGE_S3_PUBLIC_URL', 'STORAGE_S3_REGION', 'STORAGE_R2_ACCOUNT_ID', 'STORAGE_UPLOADS_TO',
];
const uploads = (name: string) => join(process.cwd(), 'uploads', name);

/** S3 bodies may arrive "aws-chunked" (size;sig\r\ndata\r\n … 0\r\ntrailers). */
function decodeAwsChunked(raw: Buffer): Buffer {
  const out: Buffer[] = [];
  let i = 0;
  for (;;) {
    const eol = raw.indexOf('\r\n', i);
    if (eol < 0) break;
    const size = parseInt(raw.subarray(i, eol).toString().split(';')[0], 16);
    if (!size) break;
    out.push(raw.subarray(eol + 2, eol + 2 + size));
    i = eol + 2 + size + 2;
  }
  return Buffer.concat(out);
}

/** A small bucket: PUT stores, GET serves (the public link), DELETE removes. Paths are /<bucket>/<key>. */
function fakeBucket() {
  const objects = new Map<string, { body: Buffer; type: string }>();
  const puts: { key: string; headers: http.IncomingHttpHeaders }[] = [];
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const key = decodeURIComponent((req.url ?? '').split('?')[0]);
      if (req.method === 'PUT') {
        const raw = Buffer.concat(chunks);
        const chunked = String(req.headers['x-amz-content-sha256'] ?? '').startsWith('STREAMING-')
          || String(req.headers['content-encoding'] ?? '').includes('aws-chunked');
        objects.set(key, { body: chunked ? decodeAwsChunked(raw) : raw, type: String(req.headers['content-type'] ?? '') });
        puts.push({ key, headers: req.headers });
        res.writeHead(200, { ETag: '"etag"' });
        return res.end();
      }
      if (req.method === 'DELETE') { objects.delete(key); res.writeHead(204); return res.end(); }
      const obj = objects.get(key);
      if (!obj) { res.writeHead(404); return res.end('NoSuchKey'); }
      res.writeHead(200, { 'Content-Type': obj.type, 'Content-Length': obj.body.length });
      res.end(obj.body);
    });
  });
  return { server, objects, puts, url: () => `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
}

describe('Move existing media between storages (e2e)', () => {
  let app: INestApplication | null = null;
  let token: string;
  const bucket = fakeBucket();
  const saved = new Map<string, string | undefined>();
  const created: string[] = [];
  const server = () => request(app!.getHttpServer());
  const auth = () => ({ Authorization: `Bearer ${token}` });

  const boot = async (env: Record<string, string> = {}) => {
    if (app) { await app.close(); app = null; }
    for (const k of STORAGE_ENV) delete process.env[k];
    Object.assign(process.env, env);
    app = await createTestApp();
    // The fake bucket listens on 127.0.0.1; production refuses private addresses.
    app.get(MediaMoveService).downloadPolicy = { allowPrivate: true, timeoutMs: 10_000 };
  };
  const bootBucket = (driver: 's3' | 'r2', extra: Record<string, string> = {}) => boot({
    ...extra,
    STORAGE_DRIVER: driver,
    STORAGE_S3_BUCKET: 'media',
    STORAGE_S3_ACCESS_KEY: 'key',
    STORAGE_S3_SECRET_KEY: 'secret',
    STORAGE_S3_ENDPOINT: bucket.url(),
    STORAGE_S3_PUBLIC_URL: `${bucket.url()}/media`,
    ...(driver === 's3' ? { STORAGE_S3_REGION: 'us-east-1' } : {}),
  });

  /** Let the app's job worker run the move to the end. */
  const waitForMove = async () => {
    for (let i = 0; i < 100; i++) {
      const res = await server().get('/api/server-settings/storage/move').set(auth()).expect(200);
      if (res.body.run && res.body.run.status !== 'running') return res.body;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error('The move did not finish');
  };
  const waitForMediaMove = async () => {
    for (let i = 0; i < 100; i++) {
      const res = await server().get('/api/media/storage').set(auth()).expect(200);
      if (res.body.run && res.body.run.status !== 'running') return res.body;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error('The move did not finish');
  };
  const prisma = () => app!.get(PrismaService);

  beforeAll(async () => {
    for (const k of STORAGE_ENV) saved.set(k, process.env[k]);
    await new Promise<void>((r) => bucket.server.listen(0, '127.0.0.1', r));
    await boot();
    await cleanDatabase(app!);
    token = await registerAdmin(app!);
  });

  afterAll(async () => {
    if (app) {
      await cleanDatabase(app);
      await app.close();
    }
    for (const name of created) if (existsSync(uploads(name))) unlinkSync(uploads(name));
    await new Promise((r) => bucket.server.close(r));
    for (const [k, v] of saved) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  });

  for (const driver of ['r2', 's3'] as const) {
    it(`whole library: this server → ${driver} → this server (deleting the old copies)`, async () => {
      await boot();
      await prisma().job.deleteMany();
      await prisma().media.deleteMany();
      await prisma().entry.deleteMany();
      await prisma().contentType.deleteMany();

      // ── Local storage: two new images, used in an entry, its history, its SEO and the brand logo
      const img = (color: string) => sharp({ create: { width: 40, height: 30, channels: 3, background: color } }).jpeg().toBuffer();
      const a = (await server().post('/api/media/upload').set(auth()).attach('file', await img('#0af'), { filename: 'a.jpg', contentType: 'image/jpeg' }).expect(201)).body;
      const b = (await server().post('/api/media/upload').set(auth()).attach('file', await img('#fa0'), { filename: 'b.jpg', contentType: 'image/jpeg' }).expect(201)).body;
      created.push(a.filename, b.filename, a.webpFilename, b.webpFilename);
      expect(a.webpFilename).toBeTruthy();
      const originals = new Map([a.filename, a.webpFilename, b.filename, b.webpFilename].map((n) => [n, readFileSync(uploads(n))]));

      const ct = (await server().post('/api/content-types').set(auth()).send({
        name: `move_${driver}`, schema: [{ name: 'title', type: 'text' }, { name: 'photo', type: 'image' }, { name: 'body', type: 'richtext' }],
      }).expect(201)).body;
      const entry = (await server().post('/api/entries').set(auth()).send({
        contentTypeId: ct.id, slug: 'p1', status: 'published',
        data: { title: 'One', photo: a.url, body: `<p><img src="${b.webpUrl}"></p>` },
        seo: { image: `${b.url}?w=1200` },
      }).expect(201)).body;
      // A second save keeps the first in the history.
      await server().put(`/api/entries/${entry.id}`).set(auth()).send({ data: { title: 'Two', photo: a.url, body: `<p><img src="${b.webpUrl}"></p>` } }).expect(200);
      await server().put('/api/brand').set(auth()).send({ brandLogoUrl: a.webpUrl }).expect(200);
      const before = await prisma().entry.findUnique({ where: { id: entry.id }, select: { updatedAt: true } });
      // Warm the public cache: the move must refresh it.
      await server().get(`/api/move-${driver}/p1`).expect(200);

      // ── Restart with the bucket set up: both files are still on this server
      await bootBucket(driver);
      let status = (await server().get('/api/server-settings/storage/move').set(auth()).expect(200)).body;
      expect(status).toMatchObject({ cloud: driver, uploadsTo: 'cloud', total: 2, counts: { local: 2, cloud: 0, other: 0 }, run: null });

      await server().post('/api/server-settings/storage/move').set(auth()).send({ to: 'cloud' }).expect(202);
      status = await waitForMove();
      expect(status.run).toMatchObject({ status: 'done', target: 'cloud', total: 2, moved: 2, failed: 0, removed: 0, entriesUpdated: 1 });
      expect(status.run.versionsUpdated).toBeGreaterThanOrEqual(1);
      expect(status.counts).toEqual({ local: 0, cloud: 2, other: 0 });

      // Same bytes in the bucket, under the same names.
      const pub = `${bucket.url()}/media`;
      for (const [name, bytes] of originals) {
        expect(bucket.objects.get(`/media/${name}`)?.body.equals(bytes)).toBe(true);
      }
      if (driver === 'r2') expect(bucket.puts.every((p) => p.headers['x-amz-acl'] === undefined)).toBe(true);
      // Without removeOld the originals stay on disk.
      for (const name of originals.keys()) expect(existsSync(uploads(name))).toBe(true);

      // Every link now points at the bucket.
      const media = await prisma().media.findMany({ orderBy: { id: 'asc' } });
      expect(media.map((m) => [m.url, m.webpUrl])).toEqual([
        [`${pub}/${a.filename}`, `${pub}/${a.webpFilename}`],
        [`${pub}/${b.filename}`, `${pub}/${b.webpFilename}`],
      ]);
      const after = await prisma().entry.findUnique({ where: { id: entry.id } });
      expect(after!.data).toMatchObject({ title: 'Two', photo: `${pub}/${a.filename}` });
      expect((after!.data as any).body).toContain(`<img src="${pub}/${b.webpFilename}"`);
      expect(JSON.stringify(after!.data)).not.toContain('/uploads/');
      expect(after!.seo).toMatchObject({ image: `${pub}/${b.filename}?w=1200` });
      expect(after!.updatedAt.getTime()).toBe(before!.updatedAt.getTime());
      const versions = await prisma().entryVersion.findMany({ where: { entryId: entry.id } });
      expect(JSON.stringify(versions.map((v) => v.data))).not.toContain(a.url);
      const brand = await prisma().setting.findUnique({ where: { id: 1 } });
      expect(brand!.brandLogoUrl).toBe(`${pub}/${a.webpFilename}`);
      const publicRead = await server().get(`/api/move-${driver}/p1`).expect(200);
      expect(JSON.stringify(publicRead.body)).toContain(`${pub}/${a.filename}`);

      // Nothing left to move there.
      await server().post('/api/server-settings/storage/move').set(auth()).send({ to: 'cloud' }).expect(400);

      // ── Same server, back to its own disk, with the local copies gone: they come
      // back from the bucket, and removeOld deletes the bucket's copies afterwards.
      for (const name of originals.keys()) unlinkSync(uploads(name));
      await server().post('/api/server-settings/storage/move').set(auth()).send({ to: 'local', removeOld: true }).expect(202);
      status = await waitForMove();
      expect(status.run).toMatchObject({ status: 'done', target: 'local', moved: 2, failed: 0, removed: 2 });
      expect(status.counts).toEqual({ local: 2, cloud: 0, other: 0 });
      for (const [name, bytes] of originals) expect(readFileSync(uploads(name)).equals(bytes)).toBe(true);
      const local = await prisma().media.findMany({ orderBy: { id: 'asc' } });
      expect(local.every((m) => m.url.endsWith(`/uploads/${m.filename}`) && m.webpUrl!.endsWith(`/uploads/${m.webpFilename}`))).toBe(true);
      const back = await prisma().entry.findUnique({ where: { id: entry.id } });
      expect(JSON.stringify(back!.data)).not.toContain(pub);
      expect(JSON.stringify(back!.seo)).not.toContain(pub);
      for (const name of originals.keys()) expect(bucket.objects.has(`/media/${name}`)).toBe(false);
    });
  }

  it('moves a selection only, with new uploads kept on this server', async () => {
    await bootBucket('r2', { STORAGE_UPLOADS_TO: 'local' });
    await prisma().job.deleteMany();
    await prisma().media.deleteMany();
    expect((await server().get('/api/media/storage').set(auth()).expect(200)).body).toMatchObject({ uploadsTo: 'local', cloud: 'r2', run: null });

    const png = (color: string) => sharp({ create: { width: 20, height: 20, channels: 3, background: color } }).png().toBuffer();
    const c = (await server().post('/api/media/upload').set(auth()).attach('file', await png('#123'), { filename: 'c.png', contentType: 'image/png' }).expect(201)).body;
    const d = (await server().post('/api/media/upload').set(auth()).attach('file', await png('#456'), { filename: 'd.png', contentType: 'image/png' }).expect(201)).body;
    created.push(c.filename, c.webpFilename, d.filename, d.webpFilename);
    expect(c.url).toMatch(/\/uploads\//);

    await server().post('/api/media/storage/move').set(auth()).send({ to: 'cloud', filenames: ['nope.png'] }).expect(404);
    await server().post('/api/media/storage/move').set(auth()).send({ to: 'local', filenames: [c.filename] }).expect(400);
    await server().post('/api/media/storage/move').set(auth()).send({ to: 'cloud', filenames: [c.filename], removeOld: true }).expect(202);
    const info = await waitForMediaMove();
    expect(info.run).toMatchObject({ status: 'done', target: 'cloud', total: 1, moved: 1, removed: 1, selection: true });

    const list = (await server().get('/api/media').set(auth()).expect(200)).body.data;
    const where = Object.fromEntries(list.map((m: any) => [m.filename, m.storage]));
    expect(where).toEqual({ [c.filename]: 'cloud', [d.filename]: 'local' });
    expect(existsSync(uploads(c.filename))).toBe(false);
    expect(existsSync(uploads(c.webpFilename))).toBe(false);
    expect(bucket.objects.has(`/media/${c.filename}`)).toBe(true);
    expect(existsSync(uploads(d.filename))).toBe(true);

    // Resizing reads the original from the bucket.
    const resized = await server().get(`/api/media/${c.filename}/transform?w=16&format=png`).expect(200);
    expect(resized.headers['content-type']).toMatch(/image\/png/);

    // Alt text and title.
    const det = (await server().put(`/api/media/${d.filename}/details`).set(auth()).send({ alt: ' A blue square ', title: 'Square' }).expect(200)).body;
    expect(det).toMatchObject({ alt: 'A blue square', title: 'Square', storage: 'local' });
    await server().put(`/api/media/${d.filename}/details`).set(auth()).send({ alt: '' }).expect(200);
    expect(await prisma().media.findUnique({ where: { filename: d.filename } })).toMatchObject({ alt: null, title: 'Square' });
    await server().put(`/api/media/${d.filename}/details`).set(auth()).send({ alt: 'x', extra: 1 }).expect(400);

    // Deleting a file in the bucket deletes it there.
    await server().delete(`/api/media/${c.filename}`).set(auth()).expect(200);
    expect(bucket.objects.has(`/media/${c.filename}`)).toBe(false);
    expect(bucket.objects.has(`/media/${c.webpFilename}`)).toBe(false);
  });

  it('lists files it could not move and moves the rest', async () => {
    await boot();
    await prisma().job.deleteMany();
    await prisma().media.deleteMany();
    const good = (await server().post('/api/media/upload').set(auth())
      .attach('file', await sharp({ create: { width: 8, height: 8, channels: 3, background: '#000' } }).png().toBuffer(), { filename: 'g.png', contentType: 'image/png' })
      .expect(201)).body;
    created.push(good.filename, good.webpFilename);
    await prisma().media.createMany({
      data: [
        { filename: '9-missing.jpg', url: `${bucket.url()}/old/9-missing.jpg`, originalName: 'm.jpg', mimetype: 'image/jpeg', size: 10 },
        { filename: '..evil.jpg', url: `${bucket.url()}/old/..evil.jpg`, originalName: 'e.jpg', mimetype: 'image/jpeg', size: 10 },
      ],
    });

    await bootBucket('s3');
    await server().post('/api/server-settings/storage/move').set(auth()).send({ to: 'cloud', removeOld: true }).expect(202);
    const status = await waitForMove();
    expect(status.run).toMatchObject({ status: 'done', total: 3, moved: 1, failed: 2, removed: 1 });
    const errors = Object.fromEntries(status.run.failures.map((f: any) => [f.filename, f.error]));
    expect(errors['9-missing.jpg']).toMatch(/HTTP 404/);
    expect(errors['..evil.jpg']).toMatch(/Unsafe file name/);
    // Failed files keep their old links (another host: never deleted from).
    expect(status.counts).toEqual({ local: 0, cloud: 1, other: 2 });
    const missing = await prisma().media.findUnique({ where: { filename: '9-missing.jpg' } });
    expect(missing!.url).toBe(`${bucket.url()}/old/9-missing.jpg`);
  });

  it('moves a WebP whose recorded size is wrong and corrects the record, but refuses a cut-off file', async () => {
    await boot();
    await prisma().job.deleteMany();
    await prisma().media.deleteMany();
    const webp = await sharp({ create: { width: 60, height: 50, channels: 3, background: 'teal' } }).webp().toBuffer();
    const row = async (filename: string, body: Buffer, size: number) => {
      created.push(filename);
      bucket.objects.set(`/media/${filename}`, { body, type: 'image/webp' });
      await prisma().media.create({ data: { filename, url: `${bucket.url()}/media/${filename}`, originalName: filename, mimetype: 'image/webp', size } });
    };
    await row('wrong-size.webp', webp, webp.length + 5000); // as older versions recorded it
    await row('cut-off.webp', webp.subarray(0, Math.floor(webp.length / 2)), webp.length);

    await server().post('/api/server-settings/storage/move').set(auth()).send({ to: 'local' }).expect(202);
    const { run } = await waitForMove();
    expect(run).toMatchObject({ moved: 1, failed: 1, failures: [expect.objectContaining({ filename: 'cut-off.webp' })] });
    expect(readFileSync(uploads('wrong-size.webp'))).toEqual(webp);
    const moved = await prisma().media.findFirst({ where: { filename: 'wrong-size.webp' } });
    expect(moved).toMatchObject({ size: webp.length, width: 60, height: 50 });
    expect(moved!.url).toMatch(/\/uploads\/wrong-size\.webp$/);
    expect(existsSync(uploads('cut-off.webp'))).toBe(false);
  });

  it('runs one move at a time, and needs settings access', async () => {
    await bootBucket('s3');
    await prisma().job.deleteMany();
    await prisma().job.create({ data: { type: 'media.move', payload: { target: 'cloud', cloud: 's3' }, runAt: new Date(Date.now() + 3_600_000) } });
    await server().post('/api/server-settings/storage/move').set(auth()).send({ to: 'local' }).expect(409);
    await prisma().job.deleteMany();
    await server().post('/api/server-settings/storage/move').set(auth()).send({ to: 'elsewhere' }).expect(400);
    await server().get('/api/server-settings/storage/move').expect(401);
    await server().post('/api/server-settings/storage/move').send({ to: 'local' }).expect(401);
    await server().post('/api/media/storage/move').send({ to: 'local', filenames: ['a.jpg'] }).expect(401);

    // Without cloud storage there is nowhere else to move to.
    await boot();
    await server().post('/api/server-settings/storage/move').set(auth()).send({ to: 'cloud' }).expect(400);
  });
});
