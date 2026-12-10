import { ConflictException } from '@nestjs/common';
import { assertSingleEntryFree } from './single-entry';

describe('assertSingleEntryFree', () => {
  const footer = { id: 7, name: 'footer', displayName: 'Footer', singleEntry: true };
  const prismaWith = (found: { slug: string } | null) => ({ entry: { findFirst: jest.fn().mockResolvedValue(found) } });

  it('lets any number of pages into a type that is not single-entry', async () => {
    const prisma = prismaWith({ slug: 'other' });
    await expect(assertSingleEntryFree(prisma, { ...footer, singleEntry: false }, 'second')).resolves.toBeUndefined();
    expect(prisma.entry.findFirst).not.toHaveBeenCalled();
  });

  it('lets the first page in', async () => {
    await expect(assertSingleEntryFree(prismaWith(null), footer, 'footer')).resolves.toBeUndefined();
  });

  it('refuses a second page, naming the one to edit', async () => {
    const attempt = assertSingleEntryFree(prismaWith({ slug: 'footer' }), footer, 'footer-2');
    await expect(attempt).rejects.toBeInstanceOf(ConflictException);
    await expect(assertSingleEntryFree(prismaWith({ slug: 'footer' }), footer, 'footer-2')).rejects.toThrow('Footer holds one page only ("footer")');
  });

  it('looks only at other live pages: translations of the page and the trash are fine', async () => {
    const prisma = prismaWith(null);
    await assertSingleEntryFree(prisma, footer, 'footer');
    expect(prisma.entry.findFirst).toHaveBeenCalledWith({
      where: { contentTypeId: 7, deletedAt: null, NOT: { slug: 'footer' } },
      select: { slug: true },
    });
  });
});
