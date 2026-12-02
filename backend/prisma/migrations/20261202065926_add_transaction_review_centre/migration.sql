-- CreateEnum
CREATE TYPE "ImportDuplicateResolution" AS ENUM ('UNRESOLVED', 'KEEP', 'EXCLUDE');

-- AlterTable
ALTER TABLE "TransactionImport" ADD COLUMN     "duplicateResolution" "ImportDuplicateResolution" NOT NULL DEFAULT 'UNRESOLVED',
ADD COLUMN     "reviewVersion" INTEGER NOT NULL DEFAULT 0;
