-- The reply to a successful submission, chosen per form. NULL keeps the default.
ALTER TABLE "forms" ADD COLUMN "successMessage" TEXT;
