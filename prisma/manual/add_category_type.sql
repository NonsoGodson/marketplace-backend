-- Adds Category.type (PRODUCT | SERVICE). Additive and idempotent: no rows are
-- deleted or rewritten, and it is safe to run more than once.
-- Existing categories receive the default 'PRODUCT'.
-- Use this when the database has no Prisma migration history (e.g. it was created
-- with `prisma db push`). Otherwise prefer `npx prisma migrate dev`.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'CategoryType') THEN
    CREATE TYPE "CategoryType" AS ENUM ('PRODUCT', 'SERVICE');
  END IF;
END $$;

ALTER TABLE "Category" ADD COLUMN IF NOT EXISTS "type" "CategoryType" NOT NULL DEFAULT 'PRODUCT';
CREATE INDEX IF NOT EXISTS "Category_type_idx" ON "Category"("type");
