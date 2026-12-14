-- Alt text and title for media files (Media → a file's side panel).
ALTER TABLE "media" ADD COLUMN "alt" TEXT,
ADD COLUMN "title" TEXT;
