import { randomUUID } from "node:crypto";

import {
    Prisma,
} from "../../../../generated/prisma/index.js";

import {
    AppError,
} from "../../../utils/AppError.js";

import {
    normalizedImportRowSchema,
} from "../import.validation.js";

import { storedReviewDataSchema } from "../review/review.validation.js";
import { requireStatementIntegrity } from "../source/statement-integrity.service.js";
import { getStatementConfirmationPolicy } from "../source/reconciliation-policy.js";
import { findFallbackMatches, hasNewFallbackCandidate } from "../source/fallback-duplicate.js";
import { loadFallbackIndex, lockStatementAccount } from "../source/fallback-duplicate.service.js";

type Db = Prisma.TransactionClient;

type ImportBatch =
    Prisma.ImportBatchGetPayload<{}>;

type Candidate = {
    rowId: string;
    transaction: Prisma.TransactionCreateManyInput;
};

export async function confirmStatementImport(
    tx: Db,
    userId: string,
    batch: ImportBatch
) {
    const batchId = batch.id;

    // The caller must already hold the batch lock
    // and have claimed the batch for processing.

    if (
        batch.userId !== userId ||
        batch.sourceFormat !== "BANK_STATEMENT"
    ) {
        throw new AppError(
            409,
            "Invalid statement import"
        );
    }

    // Defense in depth: this service also enforces reconciliation independently.
    const policy = getStatementConfirmationPolicy(batch.reconciliation, batch.totalRows);
    if (!policy.allowed) {
        throw new AppError(409, policy.blockReason ?? "Statement reconciliation blocks confirmation");
    }

    const sourceRows =
        await tx.transactionImport.findMany({
            where: {
                importBatchId: batchId,
                importBatch: { userId },
            },
            orderBy: {
                rowNumber: "asc",
            },
        });

    // Verify ALL source rows (including rejected, excluded-in-review and exact duplicates)
    // before any financial insertion or final row-status change.
    requireStatementIntegrity(batch, sourceRows);
    const pendingRows = sourceRows.filter(row => row.status === "PENDING");

    // 1. Verify review completion.

    const unreviewedRows = pendingRows.filter(
        (row) =>
            row.reviewStatus !== "APPROVED" &&
            row.reviewStatus !== "EXCLUDED"
    );

    if (unreviewedRows.length > 0) {
        throw new AppError(
            409,
            `${unreviewedRows.length} transactions still require review`
        );
    }

    // 2. Separate approved and excluded rows.

    const approvedRows = pendingRows.filter(
        (row) => row.reviewStatus === "APPROVED"
    );

    const excludedRows = pendingRows.filter(
        (row) => row.reviewStatus === "EXCLUDED"
    );

    // 3. Verify duplicate resolution.

    const unresolvedRows = approvedRows.filter(
        (row) =>
            row.duplicateMatch === "POSSIBLE" &&
            row.duplicateResolution !== "KEEP"
    );

    if (unresolvedRows.length > 0) {
        throw new AppError(
            409,
            "Resolve all possible duplicates before confirmation"
        );
    }

    // 4. Load valid categories.

    const categories = await tx.category.findMany({
        where: {
            OR: [
                { userId },
                { userId: null },
            ],
        },
        select: {
            id: true,
            type: true,
        },
    });

    const categoryMap = new Map(
        categories.map((category) => [
            category.id,
            category.type,
        ])
    );

    // 5. Validate approved financial data.

    const validatedRows = approvedRows.map((row) => {
        const result =
            normalizedImportRowSchema.safeParse(
                row.normalizedData
            );

        if (!result.success) {
            throw new AppError(
                409,
                `Invalid financial data in row ${row.rowNumber}`
            );
        }

        const original = result.data;

        const reviewedResult = storedReviewDataSchema.safeParse(row.reviewedData);
        if (!reviewedResult.success) {
            throw new AppError(409, `Invalid stored review data in row ${row.rowNumber}. Review the transaction again.`);
        }
        const reviewed = reviewedResult.data;

        if (reviewed.nature === "UNKNOWN") {
            throw new AppError(
                409,
                `Select transaction nature for row ${row.rowNumber}`
            );
        }

        if (!reviewed.description.trim()) {
            throw new AppError(
                409,
                `Description is required for row ${row.rowNumber}`
            );
        }

        if (
            reviewed.nature === "REGULAR" &&
            !reviewed.categoryId
        ) {
            throw new AppError(
                409,
                `Category is required for row ${row.rowNumber}`
            );
        }

        if (
            reviewed.categoryId &&
            categoryMap.get(reviewed.categoryId)
            !== original.type
        ) {
            throw new AppError(
                409,
                `Category is no longer valid for row ${row.rowNumber}`
            );
        }

        if (
            reviewed.nature === "LOAN_PROCEEDS" &&
            original.type !== "INCOME"
        ) {
            throw new AppError(
                409,
                `Invalid loan direction in row ${row.rowNumber}`
            );
        }

        if (
            (
                reviewed.nature === "DEBT_REPAYMENT" ||
                reviewed.nature === "CASH_WITHDRAWAL"
            ) &&
            original.type !== "EXPENSE"
        ) {
            throw new AppError(
                409,
                `Invalid transaction direction in row ${row.rowNumber}`
            );
        }

        return {
            row,
            original,
            reviewed,
        };
    });

    // The batch lock is already held. Serialize different batches for the same account
    // before reading confirmed candidates. The caller uses READ COMMITTED.
    await lockStatementAccount(tx, userId, batch.sourceAccountId);
    const historicalFallbackIndex = await loadFallbackIndex(tx, userId, batch.sourceAccountId);

    // 6. Collect strong source fingerprints.

    const sourceFingerprints = [
        ...new Set(
            approvedRows
                .map((row) => row.sourceFingerprint)
                .filter(
                    (value): value is string =>
                        typeof value === "string" &&
                        value.length > 0
                )
        ),
    ];

    // 7. Recheck existing bank transactions.

    const existingTransactions =
        sourceFingerprints.length > 0
            ? await tx.transaction.findMany({
                where: {
                    userId,
                    sourceFingerprint: {
                        in: sourceFingerprints,
                    },
                },
                select: {
                    sourceFingerprint: true,
                },
            })
            : [];

    const existingSourceFingerprints = new Set(
        existingTransactions.map(
            (transaction) =>
                transaction.sourceFingerprint
        )
    );

    const duplicateIds: string[] = [];

    const candidates: Candidate[] = [];

    // 8. Prepare financial transactions.

    for (const item of validatedRows) {
        const {
            row,
            original,
            reviewed,
        } = item;

        const sourceFingerprint =
            row.sourceFingerprint || null;

        if (
            row.duplicateMatch === "EXACT" ||
            (
                sourceFingerprint &&
                existingSourceFingerprints.has(
                    sourceFingerprint
                )
            )
        ) {
            duplicateIds.push(row.id);
            continue;
        }

        const fallbackMatches = findFallbackMatches({
            sourceAccountId: batch.sourceAccountId,
            sourceFingerprint,
            sourceMetadata: row.sourceMetadata,
        }, historicalFallbackIndex);

        // KEEP acknowledges only the candidate set known when this statement was sealed.
        // Do not mutate signed fields or silently skip a weak match.
        if (hasNewFallbackCandidate(row.rawData, fallbackMatches)) {
            throw new AppError(409, `New possible duplicate found in row ${row.rowNumber} since upload. No transactions were imported. Cancel this batch and re-upload the original statement to review the new match.`);
        }

        candidates.push({
            rowId: row.id,

            transaction: {
                id: randomUUID(),

                userId,

                categoryId: reviewed.categoryId,

                amount: original.amount,

                currency: original.currency,

                type: original.type,

                description: reviewed.description,

                merchant: reviewed.merchant,

                nature: reviewed.nature,

                paymentMethod: reviewed.paymentMethod,

                transactionDate: new Date(
                    `${original.date}T00:00:00.000Z`
                ),

                // Do not enforce legacy description-based
                // uniqueness on bank transactions.
                fingerprint: null,

                sourceAccountId:
                    batch.sourceAccountId,

                sourceFingerprint,

                ...(row.sourceMetadata !== null && {
                    sourceMetadata:
                        row.sourceMetadata as
                        Prisma.InputJsonValue,
                }),
            },
        });

        if (sourceFingerprint) {
            existingSourceFingerprints.add(
                sourceFingerprint
            );
        }
    }

    // 9. Insert approved transactions.

    let importedCount = 0;

    if (candidates.length > 0) {
        const result =
            await tx.transaction.createMany({
                data: candidates.map(
                    (item) => item.transaction
                ),
                skipDuplicates: true,
            });

        importedCount = result.count;

        // Identify successfully inserted records.

        const inserted =
            await tx.transaction.findMany({
                where: {
                    userId,
                    id: {
                        in: candidates.map(
                            (item) =>
                                item.transaction.id!
                        ),
                    },
                },
                select: {
                    id: true,
                },
            });

        const insertedIds = new Set(
            inserted.map((item) => item.id)
        );

        for (const item of candidates) {
            if (
                insertedIds.has(
                    item.transaction.id!
                )
            ) {
                await tx.transactionImport.update({
                    where: {
                        id: item.rowId,
                    },
                    data: {
                        status: "IMPORTED",

                        transactionId:
                            item.transaction.id,

                        errorMessage: null,
                    },
                });
            } else {
                duplicateIds.push(item.rowId);
            }
        }
    }

    // 10. Finalize excluded transactions.

    if (excludedRows.length > 0) {
        await tx.transactionImport.updateMany({
            where: {
                importBatchId: batchId,
                id: {
                    in: excludedRows.map(
                        (row) => row.id
                    ),
                },
            },
            data: {
                status: "EXCLUDED",

                errorMessage:
                    "Excluded by user during review",
            },
        });
    }

    // 11. Finalize duplicates.

    if (duplicateIds.length > 0) {
        await tx.transactionImport.updateMany({
            where: {
                importBatchId: batchId,
                id: {
                    in: duplicateIds,
                },
            },
            data: {
                status: "DUPLICATE",

                duplicateMatch: "EXACT",

                errorMessage:
                    "Matching bank transaction exists at confirmation",
            },
        });
    }

    // 12. Calculate final import results.

    const counts =
        await tx.transactionImport.groupBy({
            by: ["status"],
            where: {
                importBatchId: batchId,
                importBatch: { userId },
            },
            _count: {
                _all: true,
            },
        });

    function countStatus(
        status:
            | "IMPORTED"
            | "DUPLICATE"
            | "REJECTED"
            | "EXCLUDED"
            | "PENDING"
    ) {
        return counts.find(
            (item) => item.status === status
        )?._count._all ?? 0;
    }

    const finalCounts = {
        importedRows: countStatus("IMPORTED"),
        duplicateRows: countStatus("DUPLICATE"),
        rejectedRows: countStatus("REJECTED"),
        excludedRows: countStatus("EXCLUDED"),
    };

    const finalizedRows =
        finalCounts.importedRows +
        finalCounts.duplicateRows +
        finalCounts.rejectedRows +
        finalCounts.excludedRows;

    if (
        countStatus("PENDING") !== 0 ||
        finalizedRows !== batch.totalRows ||
        finalCounts.importedRows !== importedCount
    ) {
        throw new AppError(
            409,
            "Import reconciliation failed"
        );
    }

    // 13. Complete the batch.

    const completedBatch =
        await tx.importBatch.update({
            where: {
                id: batchId,
                userId,
            },
            data: {
                status: "COMPLETED",

                ...finalCounts,

                completedAt: new Date(),
            },
        });

    return {
        batch: completedBatch,

        importedRows:
            completedBatch.importedRows,

        alreadyCompleted: false,
    };
}