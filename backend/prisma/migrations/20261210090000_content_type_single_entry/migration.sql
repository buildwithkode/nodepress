-- A single-entry type holds one page (in each language), such as a site's Header or Footer:
-- the admin opens that page straight from the sidebar, and no second one can be added.
ALTER TABLE "content_types" ADD COLUMN IF NOT EXISTS "singleEntry" BOOLEAN NOT NULL DEFAULT false;
