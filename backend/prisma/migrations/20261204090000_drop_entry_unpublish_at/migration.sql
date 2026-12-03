-- Scheduled unpublish was removed; Releases still take pages off the site in batches.
DROP INDEX IF EXISTS "entries_unpublishAt_idx";
ALTER TABLE "entries" DROP COLUMN IF EXISTS "unpublishAt";
