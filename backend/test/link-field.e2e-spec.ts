import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createTestApp, cleanDatabase, registerAdmin } from './helpers';
import { lintOpenApi } from '../src/openapi/openapi-lint';

/** The link field: `{ url, title?, target? }`, as ACF's Link field. */
describe('Link field (e2e)', () => {
  let app: INestApplication;
  let auth: { Authorization: string };
  let ctId: number;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createTestApp();
    await cleanDatabase(app);
    auth = { Authorization: `Bearer ${await registerAdmin(app)}` };
    ctId = (await http().post('/api/content-types').set(auth).send({
      name: 'promo', schema: [
        { name: 'title', type: 'text' },
        { name: 'cta', type: 'link', required: true },
        { name: 'cta_href', type: 'text' },
        { name: 'items', type: 'repeater', options: { subFields: [{ name: 'link', type: 'link' }] } },
      ],
    }).expect(201)).body.id;
  });

  afterAll(async () => {
    await cleanDatabase(app);
    await app.close();
  });

  it('saves and serves a link, nested ones too', async () => {
    await http().post('/api/entries').set(auth).send({
      contentTypeId: ctId, slug: 'spring', status: 'published',
      data: {
        title: 'Spring', cta: { url: '/book', title: 'Book a call', target: '_blank' },
        items: [{ link: { url: 'https://example.com/a' } }, { link: { url: 'mailto:hi@example.com', title: 'Mail us' } }],
      },
    }).expect(201);
    const { data } = (await http().get('/api/promo/spring').expect(200)).body;
    expect(data.cta).toEqual({ url: '/book', title: 'Book a call', target: '_blank' });
    expect(data.items.map((i: any) => i.link.url)).toEqual(['https://example.com/a', 'mailto:hi@example.com']);
  });

  it('refuses unsafe or malformed links (422)', async () => {
    const send = (cta: unknown) => http().post('/api/entries').set(auth).send({ contentTypeId: ctId, slug: `bad-${Math.random()}`, data: { cta } });
    expect(JSON.stringify((await send({ url: 'javascript:alert(1)' }).expect(422)).body)).toMatch(/cta\.url/);
    expect(JSON.stringify((await send({ url: '/a', target: '_self' }).expect(422)).body)).toMatch(/cta\.target/);
    expect(JSON.stringify((await send('/a').expect(422)).body)).toMatch(/url, title, target/);
    expect(JSON.stringify((await send({ url: '/a', onclick: 'x' }).expect(422)).body)).toMatch(/cta\.onclick/);
    // Required: an absent link is refused too.
    await http().post('/api/entries').set(auth).send({ contentTypeId: ctId, slug: 'none', data: { title: 'x' } }).expect(422);
  });

  it('is a NodePressLink in GraphQL and OpenAPI', async () => {
    const res = await http().post('/graphql').send({ query: '{ promo(slug: "spring") { data { cta { url title target } items { link { url title } } } } }' }).expect(200);
    expect(res.body.errors).toBeUndefined();
    expect(res.body.data.promo.data.cta).toEqual({ url: '/book', title: 'Book a call', target: '_blank' });
    expect(res.body.data.promo.data.items[1].link).toEqual({ url: 'mailto:hi@example.com', title: 'Mail us' });

    const doc = (await http().get('/api/openapi.json').expect(200)).body;
    expect(doc.components.schemas.NodePressLink.required).toEqual(['url']);
    expect(JSON.stringify(doc.components.schemas.PromoData)).toContain('#/components/schemas/NodePressLink');
    expect(lintOpenApi(doc)).toEqual([]);
  });

  it('converts a text field holding a URL into a link, dropping values a link may not hold', async () => {
    for (const [slug, href] of [['a', ' /contact '], ['b', 'javascript:alert(1)'], ['c', '']]) {
      await http().post('/api/entries').set(auth).send({ contentTypeId: ctId, slug: `conv-${slug}`, data: { cta: { url: '/x' }, cta_href: href } }).expect(201);
    }
    const ct = (await http().get(`/api/content-types/${ctId}`).set(auth).expect(200)).body;
    const schema = ct.schema.map((f: any) => (f.name === 'cta_href' ? { ...f, type: 'link' } : f));
    await http().put(`/api/content-types/${ctId}`).set(auth).send({ schema, fieldMigrations: { convert: ['cta_href'] } }).expect(200);
    const entries = (await http().get('/api/entries').query({ contentTypeId: ctId, limit: 50 }).set(auth).expect(200)).body.data;
    const bySlug = Object.fromEntries(entries.map((e: any) => [e.slug, e.data.cta_href]));
    expect(bySlug['conv-a']).toEqual({ url: '/contact' });
    expect(bySlug['conv-b']).toBeUndefined();
    expect(bySlug['conv-c']).toBeUndefined();
  });

  it('lists the most recently edited entries first with sort=recent', async () => {
    const all = (await http().get('/api/entries').query({ sort: 'recent', limit: 50 }).set(auth).expect(200)).body.data;
    const times = all.map((e: any) => new Date(e.updatedAt).getTime());
    expect(times).toEqual([...times].sort((a, b) => b - a));
  });
});
