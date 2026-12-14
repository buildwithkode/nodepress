-- Slugs a content type's entries may not take: the website's own fixed pages (common/reserved-slugs.ts)
ALTER TABLE "content_types" ADD COLUMN "reservedSlugs" JSONB;
