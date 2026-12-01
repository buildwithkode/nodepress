import { ForbiddenException } from '@nestjs/common';
import { EntriesController } from './entries.controller';
import { PermissionsService } from '../permissions/permissions.service';

// Bulk routes check the content permission of every affected content type.
describe('EntriesController — bulk permission checks', () => {
  const entriesService = {
    bulkDelete: jest.fn().mockResolvedValue({ affected: 2 }),
    bulkPublish: jest.fn().mockResolvedValue({ affected: 2 }),
    bulkArchive: jest.fn().mockResolvedValue({ affected: 2 }),
    bulkSetPendingReview: jest.fn().mockResolvedValue({ affected: 2 }),
    bulkStage: jest.fn().mockResolvedValue({ affected: 2 }),
    bulkPromote: jest.fn().mockResolvedValue({ affected: 2 }),
  };
  // reviewer may publish blog but not news; everything else is allowed.
  const can = jest.fn(async (role: string, type: string, action: string) =>
    !(role === 'reviewer' && type === 'news' && (action === 'publish' || action === 'delete')));
  const prisma = {
    entry: {
      findMany: jest.fn().mockResolvedValue([
        { contentType: { name: 'blog' } },
        { contentType: { name: 'news' } },
        { contentType: { name: 'blog' } },
      ]),
    },
  };
  // The real shared checks (assertCanEntries) on top of a mocked can() and Prisma.
  const permissions = Object.assign(Object.create(PermissionsService.prototype), { prisma, can });
  const controller = new EntriesController(entriesService as any, {} as any, permissions as any, prisma as any, { context: async () => ({ websiteUrl: 'https://site.example', defaultLocale: 'en', settings: {} }) } as any);
  const reviewer = { id: 2, role: 'editor', customRole: 'reviewer' };
  const dto = { ids: [1, 2, 3] };

  beforeEach(() => jest.clearAllMocks());

  it('rejects the whole request with the forbidden types, without touching entries', async () => {
    const err = await controller.bulkPublish(dto, { user: reviewer }).catch((e) => e);
    expect(err).toBeInstanceOf(ForbiddenException);
    expect(err.getResponse()).toMatchObject({ forbiddenContentTypes: ['news'] });
    expect(entriesService.bulkPublish).not.toHaveBeenCalled();
    // Checked against the custom role, once per distinct type.
    expect(permissions.can).toHaveBeenCalledWith('reviewer', 'blog', 'publish');
    expect(permissions.can).toHaveBeenCalledWith('reviewer', 'news', 'publish');
    expect(permissions.can).toHaveBeenCalledTimes(2);
    expect(prisma.entry.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: { in: [1, 2, 3] }, deletedAt: null },
    }));
  });

  it('uses delete for bulk-delete, update for review, and publish for archive / stage', async () => {
    await expect(controller.bulkDelete(dto, { user: reviewer })).rejects.toThrow(ForbiddenException);
    await controller.bulkPendingReview(dto, { user: reviewer });
    expect(entriesService.bulkSetPendingReview).toHaveBeenCalledWith([1, 2, 3]);
    expect(permissions.can.mock.calls.filter((c) => c[2] === 'update')).toHaveLength(2);
    // Archiving and staging change what's live, like publishing.
    await expect(controller.bulkArchive(dto, { user: reviewer })).rejects.toThrow(ForbiddenException);
    await expect(controller.bulkStage(dto, { user: reviewer })).rejects.toThrow(ForbiddenException);
    expect(entriesService.bulkArchive).not.toHaveBeenCalled();
    expect(entriesService.bulkStage).not.toHaveBeenCalled();
  });

  it('bulk-promote needs publish for published / staging / archived, update otherwise', async () => {
    await expect(controller.bulkPromote({ ids: [1, 2], status: 'published' }, { user: reviewer }))
      .rejects.toThrow(ForbiddenException);
    await expect(controller.bulkPromote({ ids: [1, 2], status: 'staging' }, { user: reviewer }))
      .rejects.toThrow(ForbiddenException);
    await controller.bulkPromote({ ids: [1, 2], status: 'pending_review' }, { user: reviewer });
    expect(entriesService.bulkPromote).toHaveBeenCalledWith([1, 2], 'pending_review', 2);
  });

  it('falls back to the base role without a custom role', async () => {
    await controller.bulkPublish(dto, { user: { id: 3, role: 'editor' } });
    expect(permissions.can).toHaveBeenCalledWith('editor', 'news', 'publish');
    expect(entriesService.bulkPublish).toHaveBeenCalled();
  });

  it('admin passes without any lookup', async () => {
    await controller.bulkDelete(dto, { user: { id: 1, role: 'admin' } });
    expect(prisma.entry.findMany).not.toHaveBeenCalled();
    expect(permissions.can).not.toHaveBeenCalled();
    expect(entriesService.bulkDelete).toHaveBeenCalled();
  });
});

// Creating or changing an entry into a live status needs publish — including
// a create with no status, which the service stores as published.
describe('EntriesController — publish permission on create / update', () => {
  const entriesService = {
    create: jest.fn(async (dto: any) => ({ id: 9, slug: dto.slug, status: dto.status ?? 'published', contentType: { name: 'blog' } })),
    findOne: jest.fn(async () => ({ id: 9, slug: 'a', status: 'draft', contentType: { name: 'blog' } })),
    update: jest.fn(async (_id: number, dto: any) => ({ id: 9, slug: 'a', status: dto.status ?? 'draft' })),
  };
  // contributor may create and update blog entries, but not publish them.
  const can = jest.fn(async (_role: string, _type: string, action: string) => action !== 'publish');
  const prisma = { contentType: { findUnique: jest.fn().mockResolvedValue({ name: 'blog' }) } };
  const audit = { log: jest.fn() };
  const controller = new EntriesController(entriesService as any, audit as any, { can } as any, prisma as any, {} as any);
  const req = { user: { id: 5, role: 'contributor' }, ip: '127.0.0.1' };
  const base = { contentTypeId: 1, slug: 'a', data: {} };

  beforeEach(() => jest.clearAllMocks());

  it('refuses a create with no status (it would go live)', async () => {
    await expect(controller.create(base as any, req)).rejects.toThrow(ForbiddenException);
    expect(can).toHaveBeenCalledWith('contributor', 'blog', 'publish');
    expect(entriesService.create).not.toHaveBeenCalled();
  });

  it.each(['published', 'staging', 'archived'])('refuses a create as %s', async (status) => {
    await expect(controller.create({ ...base, status } as any, req)).rejects.toThrow(ForbiddenException);
    expect(entriesService.create).not.toHaveBeenCalled();
  });

  it.each(['draft', 'pending_review'])('allows a create as %s', async (status) => {
    await controller.create({ ...base, status } as any, req);
    expect(entriesService.create).toHaveBeenCalled();
    expect(can).not.toHaveBeenCalledWith('contributor', 'blog', 'publish');
  });

  it.each(['published', 'staging', 'archived'])('refuses moving a draft to %s', async (status) => {
    await expect(controller.update(9, { status } as any, req)).rejects.toThrow(ForbiddenException);
    expect(entriesService.update).not.toHaveBeenCalled();
  });

  it('allows an edit that keeps the status, or sends it for review', async () => {
    await controller.update(9, { status: 'draft', data: { title: 'x' } } as any, req);
    await controller.update(9, { status: 'pending_review' } as any, req);
    expect(entriesService.update).toHaveBeenCalledTimes(2);
  });
});
