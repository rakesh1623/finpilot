/*
  Warnings:

  - A unique constraint covering the columns `[sourceFingerprint]` on the table `Transaction` will be added. If there are existing duplicate values, this will fail.

*/
-- CreateEnum
CREATE TYPE "TransactionNature" AS ENUM ('REGULAR', 'TRANSFER', 'INVESTMENT', 'REFUND', 'DEBT_REPAYMENT', 'LOAN_PROCEEDS', 'CASH_WITHDRAWAL', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "TransactionPaymentMethod" AS ENUM ('UPI', 'NEFT', 'IMPS', 'RTGS', 'ACH', 'CARD', 'ATM', 'CHEQUE', 'CASH', 'BANK_TRANSFER', 'OTHER', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "ImportDocumentType" AS ENUM ('CSV', 'XLS', 'XLSX', 'PDF');

-- CreateEnum
CREATE TYPE "ImportSourceFormat" AS ENUM ('TRANSACTION_TEMPLATE', 'BANK_STATEMENT');

-- CreateEnum
CREATE TYPE "ImportReviewStatus" AS ENUM ('NOT_REQUIRED', 'PENDING', 'APPROVED', 'EXCLUDED');

-- CreateEnum
CREATE TYPE "ImportDuplicateMatch" AS ENUM ('NONE', 'EXACT', 'POSSIBLE');

-- AlterTable
ALTER TABLE "ImportBatch" ADD COLUMN     "documentType" "ImportDocumentType",
ADD COLUMN     "fileHash" TEXT,
ADD COLUMN     "reconciliation" JSONB,
ADD COLUMN     "sourceAccountId" TEXT,
ADD COLUMN     "sourceAccountLast4" TEXT,
ADD COLUMN     "sourceBank" TEXT,
ADD COLUMN     "sourceFormat" "ImportSourceFormat" NOT NULL DEFAULT 'TRANSACTION_TEMPLATE';

-- AlterTable
ALTER TABLE "Transaction" ADD COLUMN     "nature" "TransactionNature" NOT NULL DEFAULT 'REGULAR',
ADD COLUMN     "paymentMethod" "TransactionPaymentMethod" NOT NULL DEFAULT 'UNKNOWN',
ADD COLUMN     "sourceAccountId" TEXT,
ADD COLUMN     "sourceFingerprint" TEXT,
ADD COLUMN     "sourceMetadata" JSONB;

-- AlterTable
ALTER TABLE "TransactionImport" ADD COLUMN     "duplicateMatch" "ImportDuplicateMatch" NOT NULL DEFAULT 'NONE',
ADD COLUMN     "reviewStatus" "ImportReviewStatus" NOT NULL DEFAULT 'NOT_REQUIRED',
ADD COLUMN     "reviewedAt" TIMESTAMP(3),
ADD COLUMN     "reviewedData" JSONB,
ADD COLUMN     "sourceFingerprint" TEXT,
ADD COLUMN     "sourceMetadata" JSONB,
ADD COLUMN     "suggestedNature" "TransactionNature";

-- CreateIndex
CREATE INDEX "ImportBatch_userId_fileHash_idx" ON "ImportBatch"("userId", "fileHash");

-- CreateIndex
CREATE INDEX "ImportBatch_userId_sourceAccountId_idx" ON "ImportBatch"("userId", "sourceAccountId");

-- CreateIndex
CREATE UNIQUE INDEX "Transaction_sourceFingerprint_key" ON "Transaction"("sourceFingerprint");

-- CreateIndex
CREATE INDEX "Transaction_userId_nature_transactionDate_idx" ON "Transaction"("userId", "nature", "transactionDate");

-- CreateIndex
CREATE INDEX "Transaction_userId_sourceAccountId_transactionDate_idx" ON "Transaction"("userId", "sourceAccountId", "transactionDate");

-- CreateIndex
CREATE INDEX "TransactionImport_importBatchId_reviewStatus_idx" ON "TransactionImport"("importBatchId", "reviewStatus");

-- CreateIndex
CREATE INDEX "TransactionImport_importBatchId_duplicateMatch_idx" ON "TransactionImport"("importBatchId", "duplicateMatch");

-- CreateIndex
CREATE INDEX "TransactionImport_sourceFingerprint_idx" ON "TransactionImport"("sourceFingerprint");
