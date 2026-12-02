-- AlterEnum
ALTER TYPE "ImportRowStatus" ADD VALUE 'EXCLUDED';

-- AlterTable
ALTER TABLE "ImportBatch" ADD COLUMN     "completedAt" TIMESTAMP(3),
ADD COLUMN     "duplicateRows" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "excludedRows" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "rejectedRows" INTEGER NOT NULL DEFAULT 0;
