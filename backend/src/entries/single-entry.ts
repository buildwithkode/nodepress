import { ConflictException } from '@nestjs/common';

interface SingleEntryType {
  id: number;
  name: string;
  displayName?: string | null;
  singleEntry?: boolean;
}

interface EntryFinder {
  entry: { findFirst(args: unknown): Promise<{ slug: string } | null> };
}

/**
 * A single-entry type (a site's Header or Footer, say) holds one page, in as many languages as
 * it likes. Refuses a page with another slug while one is there; a translation of that page, or
 * a page restored from the trash, is fine.
 */
export async function assertSingleEntryFree(prisma: EntryFinder, contentType: SingleEntryType, slug: string): Promise<void> {
  if (!contentType.singleEntry) return;
  const other = await prisma.entry.findFirst({
    where: { contentTypeId: contentType.id, deletedAt: null, NOT: { slug } },
    select: { slug: true },
  });
  if (other) {
    const label = contentType.displayName?.trim() || contentType.name;
    throw new ConflictException(`${label} holds one page only ("${other.slug}"). Edit that page instead of adding another.`);
  }
}
