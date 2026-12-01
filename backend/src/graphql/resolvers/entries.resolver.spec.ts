import { ForbiddenException } from '@nestjs/common';
import { EntriesResolver } from './entries.resolver';

// createEntry / updateEntry: a live status needs publish, and an explicit
// `status: null` stays a draft instead of falling through to published.
describe('EntriesResolver — publish permission', () => {
  const entriesService = { create: jest.fn(async (dto: any) => dto), update: jest.fn(async (_id: number, dto: any) => dto) };
  const permissions = {
    assertCanContentType: jest.fn(async (_u: any, _id: number, action: string) => {
      if (action === 'publish') throw new ForbiddenException('no publish');
    }),
    assertCanEntries: jest.fn(async (_u: any, _ids: number[], action: string) => {
      if (action === 'publish') throw new ForbiddenException('no publish');
    }),
  };
  const resolver = new EntriesResolver(entriesService as any, permissions as any, {} as any);
  const ctx = { req: { user: { id: 5, role: 'contributor' } } };

  beforeEach(() => jest.clearAllMocks());

  it('stores an explicit null status as a draft', async () => {
    const out: any = await resolver.createEntry(1, 'a', 'en', null as any, '{}', ctx);
    expect(out.status).toBe('draft');
  });

  it.each(['published', 'staging', 'archived'])('refuses createEntry as %s', async (status) => {
    await expect(resolver.createEntry(1, 'a', 'en', status, '{}', ctx)).rejects.toThrow(ForbiddenException);
    expect(entriesService.create).not.toHaveBeenCalled();
  });

  it.each(['staging', 'archived'])('refuses updateEntry to %s', async (status) => {
    await expect(resolver.updateEntry(9, undefined, status, undefined, ctx)).rejects.toThrow(ForbiddenException);
    expect(entriesService.update).not.toHaveBeenCalled();
  });
});
