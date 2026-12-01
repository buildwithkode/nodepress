import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp, cleanDatabase, registerAdmin, inviteUser } from './helpers';

describe('Cookie consent (e2e)', () => {
  let app: INestApplication;
  let adminToken: string;
  let editorToken: string;
  const http = () => request(app.getHttpServer());
  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

  beforeAll(async () => {
    app = await createTestApp();
    await cleanDatabase(app);
    adminToken = await registerAdmin(app);
    // The settings row outlives cleanDatabase.
    await app.get(PrismaService).setting.updateMany({ data: { consent: Prisma.DbNull } });
    editorToken = (await inviteUser(app, adminToken, 'editor@consent.test', 'editor')).token;
  });

  afterAll(async () => {
    await cleanDatabase(app);
    await app.close();
  });

  it('serves the banner script and config to anyone; off by default', async () => {
    const js = await http().get('/api/consent/script.js').expect(200);
    expect(js.headers['content-type']).toMatch(/javascript/);
    expect(js.headers['cache-control']).toContain('max-age=300');
    expect(js.text).toContain('np_consent');
    const cfg = await http().get('/api/consent/config').expect(200);
    expect(cfg.body).toMatchObject({ enabled: false, version: 1, defaultLocale: 'en' });
    expect(cfg.body.texts.en.acceptAll).toBe('Accept all');
    const preview = await http().get('/api/consent/preview').expect(200);
    expect(preview.text).toContain('src="script.js?preview=1"');
    expect((await http().get('/api/consent/script.js?preview=1').expect(200)).headers['cache-control']).toBe('no-store');
  });

  it('settings need the consent module: editors have none by default', async () => {
    await http().get('/api/consent/settings').expect(401);
    await http().get('/api/consent/settings').set(auth(editorToken)).expect(403);
    await http().put('/api/consent/settings').set(auth(editorToken)).send({ enabled: true }).expect(403);
    await http().post('/api/consent/renew').set(auth(editorToken)).expect(403);
  });

  it('saves, validates, renews and audits; the public script follows', async () => {
    const s = await http().put('/api/consent/settings').set(auth(adminToken))
      .send({ enabled: true, googleAnalyticsId: 'G-E2ETEST1', texts: { en: { title: 'Cookies?' } } }).expect(200);
    expect(s.body).toMatchObject({ enabled: true, googleAnalyticsId: 'G-E2ETEST1', version: 1 });
    await http().put('/api/consent/settings').set(auth(adminToken)).send({ googleAnalyticsId: 'UA-1-1' }).expect(400);
    await http().put('/api/consent/settings').set(auth(adminToken))
      .send({ scripts: [{ name: 'x', src: 'http://insecure.test/x.js', category: 'analytics' }] }).expect(400);

    const got = await http().get('/api/consent/settings').set(auth(adminToken)).expect(200);
    expect(got.body.scriptUrl).toMatch(/\/api\/consent\/script\.js$/);

    expect((await http().post('/api/consent/renew').set(auth(adminToken)).expect(201)).body.version).toBe(2);
    const cfg = await http().get('/api/consent/config').expect(200);
    expect(cfg.body).toMatchObject({ enabled: true, version: 2, googleAnalyticsId: 'G-E2ETEST1' });
    expect(cfg.body.texts.en.title).toBe('Cookies?');

    const prisma = app.get(PrismaService);
    const logs = await prisma.auditLog.findMany({ where: { resource: 'settings', resourceId: 'consent' } });
    expect(logs.length).toBeGreaterThanOrEqual(2);
  });
});
