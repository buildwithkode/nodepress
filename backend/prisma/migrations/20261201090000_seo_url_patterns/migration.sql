-- URL patterns per content type, sitemap opt-out, and site-wide SEO defaults.
ALTER TABLE "content_types" ADD COLUMN "urlPattern" TEXT;
ALTER TABLE "content_types" ADD COLUMN "inSitemap" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "settings" ADD COLUMN "seo" JSONB;

-- Structured data (JSON-LD) template per content type.
ALTER TABLE "content_types" ADD COLUMN "jsonLd" TEXT;

-- Site-wide SEO audit runs.
CREATE TABLE "seo_audit_runs" (
    "id" SERIAL NOT NULL,
    "score" INTEGER NOT NULL,
    "pages" INTEGER NOT NULL,
    "issues" INTEGER NOT NULL,
    "summary" JSONB NOT NULL,
    "details" JSONB NOT NULL,
    "userId" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "seo_audit_runs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "seo_audit_runs_createdAt_idx" ON "seo_audit_runs"("createdAt");
