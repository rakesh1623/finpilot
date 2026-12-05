import type { Prisma } from "../../../../generated/prisma/index.js";
import { AppError } from "../../../utils/AppError.js";
import { storedReviewDataSchema } from "../review/review.validation.js";
import { checkFinalization, getStagedRowIssue, type AccountingRow } from "./row-consistency.js";

export function getReviewConsistencyIssue(totalRows: number, rows: readonly AccountingRow[]): string | null {
    const issue = getStagedRowIssue(totalRows, rows, true);
    if (issue) return issue;
    for (const row of rows) {
        if (row.reviewedData !== null && !storedReviewDataSchema.safeParse(row.reviewedData).success) {
            return `Invalid stored review data in row ${row.rowNumber}`;
        }
    }
    return null;
}

export function requireReviewConsistency(totalRows: number, rows: readonly AccountingRow[]) {
    const issue = getReviewConsistencyIssue(totalRows, rows);
    if (issue) throw new AppError(409, issue);
}

/** Must run inside the same confirmation transaction, before marking the batch COMPLETED. */
export async function requireFinalAccounting(
    tx: Prisma.TransactionClient,
    batch: Prisma.ImportBatchGetPayload<{}>,
    before: readonly AccountingRow[],
    importedLinks: ReadonlyMap<string, string>,
    duplicateIds: readonly string[],
    insertedCount: number
) {
    const after = await tx.transactionImport.findMany({
        where: { importBatchId: batch.id, importBatch: { userId: batch.userId } },
    });
    const ids = [...importedLinks.values()];
    const owned = ids.length ? await tx.transaction.findMany({
        where: { userId: batch.userId, id: { in: ids } },
        select: { id: true },
    }) : [];
    const result = checkFinalization({
        totalRows: batch.totalRows,
        bank: batch.sourceFormat === "BANK_STATEMENT",
        before, after, importedLinks, duplicateIds, insertedCount,
        ownedTransactionIds: new Set(owned.map(row => row.id)),
    });
    if (!result.ok) throw new AppError(409, `Import accounting failed: ${result.issue}`);
    return result.counts;
}
