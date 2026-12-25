-- New installs show the new product name until a brand is set. Existing rows keep their name.
ALTER TABLE "settings" ALTER COLUMN "brandName" SET DEFAULT 'KodeCMS';
