import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createTestApp, cleanDatabase, registerAdmin } from './helpers';

describe('Reserved slugs (e2e)', () => {
  let app: INestApplication;
  let token: string;
  let typeId: number;
  const http = () => request(app.getHttpServer());
  const auth = () => ({ Authorization: `Bearer ${token}` });

  beforeAll(async () => {
    app = await createTestApp();
    await cleanDatabase(app);
    token = await registerAdmin(app);
    const ct = await http()
      .post('/api/content-types')
      .set(auth())
      .send({ name: 'page', schema: [{ name: 'title', type: 'text' }], urlPattern: '/{slug}', reservedSlugs: [' Blog ', '/contact/', 'blog'] })
      .expect(201);
    typeId = ct.body.id;
  });

  afterAll(async () => {
    await cleanDatabase(app);
    await app.close();
  });

  it('stores the list cleaned up', async () => {
    const ct = await http().get(`/api/content-types/${typeId}`).set(auth()).expect(200);
    expect(ct.body.reservedSlugs).toEqual(['blog', 'contact']);
  });

  it('refuses a list entry that is not a slug', async () => {
    await http().put(`/api/content-types/${typeId}`).set(auth()).send({ reservedSlugs: ['not a slug'] }).expect(400);
  });

  it('refuses a reserved slug when creating, in the admin and the public API', async () => {
    const res = await http().post('/api/entries').set(auth()).send({ contentTypeId: typeId, slug: 'blog', data: { title: 'B' } }).expect(400);
    expect(res.body.message).toMatch(/reserved/);
    await http().post('/api/page').set(auth()).send({ slug: 'contact', data: { title: 'C' } }).expect(400);
    await http().post('/api/entries').set(auth()).send({ contentTypeId: typeId, slug: 'blog-tips', data: { title: 'OK' } }).expect(201);
  });

  it('refuses renaming a page to a reserved slug, but a page that already has one still saves', async () => {
    const created = await http().post('/api/entries').set(auth()).send({ contentTypeId: typeId, slug: 'about', data: { title: 'About' } }).expect(201);
    await http().put(`/api/entries/${created.body.id}`).set(auth()).send({ slug: 'contact' }).expect(400);

    // Reserve a slug an entry already has: it keeps saving under it.
    await http().put(`/api/content-types/${typeId}`).set(auth()).send({ reservedSlugs: ['blog', 'contact', 'about'] }).expect(200);
    await http().put(`/api/entries/${created.body.id}`).set(auth()).send({ data: { title: 'About us' } }).expect(200);
  });

  it('travels with the schema export, and clears with an empty list', async () => {
    const exp = await http().get('/api/content-types/export').set(auth()).expect(200);
    expect(exp.body.contentTypes.find((c: any) => c.name === 'page').reservedSlugs).toEqual(['blog', 'contact', 'about']);
    await http().put(`/api/content-types/${typeId}`).set(auth()).send({ reservedSlugs: [] }).expect(200);
    await http().post('/api/entries').set(auth()).send({ contentTypeId: typeId, slug: 'blog', data: { title: 'B' } }).expect(201);
  });
});
