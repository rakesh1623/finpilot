import { Prisma } from "../../../../generated/prisma/index.js";

import { prisma } from "../../../lib/prisma.js";
import { AppError } from "../../../utils/AppError.js";
import { getStatementConfirmationPolicy, type StatementConfirmationPolicy } from "../source/reconciliation-policy.js";
import { getStatementIntegrityPolicy, requireStatementIntegrity } from "../source/statement-integrity.service.js";

import {
    transactionNatureSchema,
    paymentMethodSchema,
    reviewActionSchema,
    storedReviewDataSchema,
    type ReviewQuery,
    type ReviewAction,
    type BulkReview,
} from "./review.validation.js";

type Db = Prisma.TransactionClient;

type ImportRow =
    Prisma.TransactionImportGetPayload<{}>;

function asObject(
    value: Prisma.JsonValue | null | undefined
): Record<string, unknown> {
    if (
        value &&
        typeof value === "object" &&
        !Array.isArray(value)
    ) {
        return value as Record<string, unknown>;
    }

    return {};
}

async function getReviewBatch(
    db: Db,
    userId: string,
    batchId: string,
    requireEditable = false
) {
    const batch = await db.importBatch.findFirst({
        where: {
            id: batchId,
            userId,
        },
    });

    if (!batch) {
        throw new AppError(404, "Import batch not found");
    }

    if (batch.sourceFormat !== "BANK_STATEMENT") {
        throw new AppError(
            409,
            "This import does not require statement review"
        );
    }

    if (requireEditable && batch.status !== "REVIEW") {
        throw new AppError(
            409,
            "This import is no longer editable"
        );
    }

    return batch;
}

async function lockReviewBatch(
    db: Db,
    userId: string,
    batchId: string
) {
    const locked = await db.$queryRaw<
        { id: string }[]
    >`
        SELECT "id"
        FROM "ImportBatch"
        WHERE "id" = ${batchId}
          AND "userId" = ${userId}
        FOR UPDATE
    `;

    if (locked.length === 0) {
        throw new AppError(
            404,
            "Import batch not found"
        );
    }

    return getReviewBatch(
        db,
        userId,
        batchId,
        true
    );
}

export function getEffectiveData(row: ImportRow) {
    const normalized = asObject(row.normalizedData);
    const raw = asObject(row.rawData);
    const reviewed = asObject(row.reviewedData);

    const nature = transactionNatureSchema.safeParse(
        reviewed.nature ??
        row.suggestedNature ??
        "UNKNOWN"
    );

    const paymentMethod = paymentMethodSchema.safeParse(
        reviewed.paymentMethod ??
        raw.suggestedPaymentMethod ??
        raw.paymentMethod ??
        "UNKNOWN"
    );

    return {
        description: String(
            reviewed.description ??
            normalized.description ??
            ""
        ),

        merchant:
            "merchant" in reviewed
                ? reviewed.merchant as string | null
                : (normalized.merchant as string | null) ?? null,

        categoryId:
            "categoryId" in reviewed
                ? reviewed.categoryId as string | null
                : (normalized.categoryId as string | null) ?? null,

        nature: nature.success
            ? nature.data
            : "UNKNOWN" as const,

        paymentMethod: paymentMethod.success
            ? paymentMethod.data
            : "UNKNOWN" as const,
    };
}

function serializeReviewRow(row: ImportRow) {
    const normalized = asObject(row.normalizedData);
    const raw = asObject(row.rawData);

    return {
        id: row.id,
        rowNumber: row.rowNumber,

        status: row.status,
        reviewStatus: row.reviewStatus,

        duplicateMatch: row.duplicateMatch,
        duplicateResolution: row.duplicateResolution,

        reviewVersion: row.reviewVersion,
        reviewedAt: row.reviewedAt,

        suggestedNature: row.suggestedNature,

        amount: normalized.amount ?? null,
        currency: normalized.currency ?? "INR",
        type: normalized.type ?? null,
        date: normalized.date ?? normalized.transactionDate ?? null,

        originalNarration:
            raw.sourceDescription ??
            raw.description ??
            normalized.description ??
            "",

        effectiveData: getEffectiveData(row),

        errorMessage: row.errorMessage,
    };
}

async function validateReviewCategory(
    db: Db,
    userId: string,
    categoryId: string | null,
    transactionType: unknown
) {
    if (!categoryId) return;

    if (
        transactionType !== "INCOME" &&
        transactionType !== "EXPENSE"
    ) {
        throw new AppError(
            400,
            "Invalid transaction direction"
        );
    }

    const category = await db.category.findFirst({
        where: {
            id: categoryId,
            type: transactionType,

            OR: [
                { userId },
                { userId: null },
            ],
        },
    });

    if (!category) {
        throw new AppError(
            400,
            "Invalid category for this transaction"
        );
    }
}

async function buildReviewSummary(
    db: Db,
    userId: string,
    batch: Prisma.ImportBatchGetPayload<{}>,
    integrityPolicy: StatementConfirmationPolicy | null
) {
    const batchId = batch.id;
    const reconciliationPolicy = getStatementConfirmationPolicy(
        batch.reconciliation,
        batch.totalRows
    );
    // Completed rows have changed status intentionally; never reverify their staging seal.
    const confirmationPolicy = batch.status === "REVIEW" && integrityPolicy?.allowed === false
        ? integrityPolicy
        : reconciliationPolicy;

    const rows = await db.transactionImport.groupBy({
        by: [
            "status",
            "reviewStatus",
            "duplicateMatch",
            "duplicateResolution",
        ],

        where: {
            importBatchId: batchId,
            importBatch: { userId },
        },

        _count: { _all: true },
    });

    let totalRows = 0;
    let pending = 0;
    let approved = 0;
    let excluded = 0;
    let rejected = 0;
    let exactDuplicates = 0;
    let possibleDuplicates = 0;
    let unresolvedDuplicates = 0;
    let imported = 0;

    for (const row of rows) {
        const count = row._count._all;

        totalRows += count;

        if (row.status === "REJECTED") {
            rejected += count;
            continue;
        }

        if (row.status === "DUPLICATE") {
            exactDuplicates += count;
            continue;
        }

        if (row.status === "IMPORTED") {
            imported += count;
            continue;
        }

        if (row.status === "EXCLUDED") {
            excluded += count;
            continue;
        }

        if (row.status !== "PENDING") continue;

        if (row.reviewStatus === "APPROVED") {
            approved += count;
        } else if (row.reviewStatus === "EXCLUDED") {
            excluded += count;
        } else {
            pending += count;
        }

        if (row.duplicateMatch === "POSSIBLE") {
            possibleDuplicates += count;

            if (
                row.duplicateResolution === "UNRESOLVED" &&
                row.reviewStatus !== "EXCLUDED"
            ) {
                unresolvedDuplicates += count;
            }
        }
    }

    const reviewableRows =
        pending + approved + excluded + imported;

    const reviewedRows =
        approved + excluded + imported;

    const progressPercentage =
        reviewableRows === 0
            ? 100
            : Number(
                (
                    reviewedRows /
                    reviewableRows *
                    100
                ).toFixed(2)
            );

    return {
        totalRows,
        reviewableRows,
        reviewedRows,

        pending,
        approved,
        excluded,
        rejected,
        exactDuplicates,
        possibleDuplicates,
        unresolvedDuplicates,
        imported,

        progressPercentage,

        reviewComplete:
            pending === 0 &&
            unresolvedDuplicates === 0,

        confirmationPolicy,

        readyForConfirmation:
            batch.status === "REVIEW" &&
            confirmationPolicy.allowed &&
            pending === 0 &&
            unresolvedDuplicates === 0 &&
            (approved + excluded) > 0,
    };
}

export async function getTransactionReviews(
    userId: string,
    batchId: string,
    filters: ReviewQuery
) {
    return prisma.$transaction(async (db) => {
        const batch = await getReviewBatch(
            db,
            userId,
            batchId
        );

        const rows = await db.transactionImport.findMany({
            where: {
                importBatchId: batchId,
                importBatch: { userId },
            },
            orderBy: {
                rowNumber: "asc",
            },
        });

        const serialized = rows.map(serializeReviewRow);

        const search = filters.search?.toLowerCase();

        const filtered = serialized.filter(row => {
            if (
                filters.reviewStatus &&
                row.reviewStatus !== filters.reviewStatus
            ) {
                return false;
            }

            if (
                filters.nature &&
                row.effectiveData.nature !== filters.nature
            ) {
                return false;
            }

            if (
                filters.duplicateMatch &&
                row.duplicateMatch !== filters.duplicateMatch
            ) {
                return false;
            }

            if (search) {
                const searchableText = [
                    row.originalNarration,
                    row.effectiveData.description,
                    row.effectiveData.merchant,
                ].join(" ").toLowerCase();

                if (!searchableText.includes(search)) {
                    return false;
                }
            }

            return true;
        });

        const start =
            (filters.page - 1) * filters.limit;

        const summary = await buildReviewSummary(
            db,
            userId,
            batch,
            batch.status === "REVIEW" ? getStatementIntegrityPolicy(batch, rows) : null
        );

        return {
            batch: {
                id: batch.id,
                status: batch.status,
                sourceBank: batch.sourceBank,
                sourceAccountLast4: batch.sourceAccountLast4,
                reconciliation: batch.reconciliation,
            },

            summary,

            rows: filtered.slice(
                start,
                start + filters.limit
            ),

            pagination: {
                page: filters.page,
                limit: filters.limit,
                total: filtered.length,
                totalPages: Math.ceil(
                    filtered.length / filters.limit
                ),
            },
        };
    }, {
        isolationLevel:
            Prisma.TransactionIsolationLevel.RepeatableRead,
        maxWait: 10000,
        timeout: 15000,
    });
}

async function applyReviewAction(
    db: Db,
    userId: string,
    batchId: string,
    rowId: string,
    input: ReviewAction
) {
    input = reviewActionSchema.parse(input);
    const row = await db.transactionImport.findFirst({
        where: {
            id: rowId,
            importBatchId: batchId,
            importBatch: { userId },
        },
    });

    if (!row) {
        throw new AppError(
            404,
            "Import transaction not found"
        );
    }

    if (row.status !== "PENDING") {
        throw new AppError(
            409,
            "This transaction cannot be reviewed"
        );
    }

    if (row.duplicateMatch === "EXACT") {
        throw new AppError(
            409,
            "Exact duplicates cannot be approved"
        );
    }

    if (row.reviewVersion !== input.expectedVersion) {
        throw new AppError(
            409,
            "Transaction review changed. Refresh and retry."
        );
    }

    if (
        input.duplicateResolution &&
        row.duplicateMatch !== "POSSIBLE"
    ) {
        throw new AppError(
            400,
            "This transaction does not require duplicate resolution"
        );
    }

    if (
        (input.action === "RESET" ||
            input.action === "EXCLUDE") &&
        input.changes
    ) {
        throw new AppError(
            400,
            "Changes are not allowed for this action"
        );
    }

    const effectiveResult = storedReviewDataSchema.safeParse({
        ...getEffectiveData(row),
        ...input.changes,
    });
    if (!effectiveResult.success) {
        throw new AppError(409, "Invalid effective review data. Correct the transaction and retry.");
    }
    const effectiveData = effectiveResult.data;

    const normalized = asObject(row.normalizedData);

    let duplicateResolution =
        input.duplicateResolution ??
        row.duplicateResolution;

    let reviewStatus:
        "PENDING" |
        "APPROVED" |
        "EXCLUDED" = "PENDING";

    if (input.action === "RESET") {
        duplicateResolution = "UNRESOLVED";
    }

    if (input.action === "EXCLUDE") {
        reviewStatus = "EXCLUDED";

        duplicateResolution =
            row.duplicateMatch === "POSSIBLE"
                ? "EXCLUDE"
                : "UNRESOLVED";
    }

    if (input.action === "SAVE") {
        if (duplicateResolution === "EXCLUDE") {
            throw new AppError(
                400,
                "Use the exclude action to exclude a duplicate"
            );
        }

        await validateReviewCategory(
            db,
            userId,
            effectiveData.categoryId,
            normalized.type
        );
    }

    if (input.action === "APPROVE") {
        if (
            row.duplicateMatch === "POSSIBLE" &&
            duplicateResolution !== "KEEP"
        ) {
            throw new AppError(
                409,
                "Resolve the possible duplicate before approval"
            );
        }

        if (effectiveData.nature === "UNKNOWN") {
            throw new AppError(
                400,
                "Select a transaction nature before approval"
            );
        }

        if (!effectiveData.description.trim()) {
            throw new AppError(
                400,
                "Transaction description is required"
            );
        }

        if (
            effectiveData.nature === "REGULAR" &&
            !effectiveData.categoryId
        ) {
            throw new AppError(
                400,
                "Select a category for regular transactions"
            );
        }

        if (
            effectiveData.nature === "LOAN_PROCEEDS" &&
            normalized.type !== "INCOME"
        ) {
            throw new AppError(
                400,
                "Loan proceeds must be an inflow"
            );
        }

        if (
            ["DEBT_REPAYMENT", "CASH_WITHDRAWAL"].includes(
                effectiveData.nature
            ) &&
            normalized.type !== "EXPENSE"
        ) {
            throw new AppError(
                400,
                "Selected nature requires an outflow"
            );
        }

        await validateReviewCategory(
            db,
            userId,
            effectiveData.categoryId,
            normalized.type
        );

        reviewStatus = "APPROVED";
    }

    const updated = await db.transactionImport.updateMany({
        where: {
            id: rowId,
            importBatchId: batchId,
            importBatch: {
                userId,
                status: "REVIEW",
            },
            status: "PENDING",
            reviewVersion: input.expectedVersion,
        },

        data: {
            reviewStatus,
            duplicateResolution,

            reviewedData:
                effectiveData as Prisma.InputJsonValue,

            reviewedAt:
                reviewStatus === "PENDING"
                    ? null
                    : new Date(),

            reviewVersion: {
                increment: 1,
            },
        },
    });

    if (updated.count !== 1) {
        throw new AppError(
            409,
            "Review conflict. Refresh and retry."
        );
    }

    const updatedRow =
        await db.transactionImport.findUniqueOrThrow({
            where: { id: rowId },
        });

    return serializeReviewRow(updatedRow);
}

export async function reviewTransaction(
    userId: string,
    batchId: string,
    rowId: string,
    input: ReviewAction
) {
    return prisma.$transaction(async (db) => {
        const batch = await lockReviewBatch(
            db,
            userId,
            batchId
        );

        const sourceRows = await db.transactionImport.findMany({
            where: { importBatchId: batchId, importBatch: { userId } },
        });
        const integrityPolicy = requireStatementIntegrity(batch, sourceRows);

        const row = await applyReviewAction(
            db,
            userId,
            batchId,
            rowId,
            input
        );

        const summary = await buildReviewSummary(
            db,
            userId,
            batch,
            integrityPolicy
        );

        return {
            row,
            summary,
        };
    }, {
        maxWait: 10000,
        timeout: 15000,
    });
}

export async function bulkReviewTransactions(
    userId: string,
    batchId: string,
    input: BulkReview
) {
    return prisma.$transaction(async (db) => {
        const batch = await lockReviewBatch(
            db,
            userId,
            batchId
        );

        const sourceRows = await db.transactionImport.findMany({
            where: { importBatchId: batchId, importBatch: { userId } },
        });
        const integrityPolicy = requireStatementIntegrity(batch, sourceRows);

        const updatedRows = [];

        for (const item of input.rows) {
            const row = await applyReviewAction(
                db,
                userId,
                batchId,
                item.rowId,
                {
                    action: input.action,
                    expectedVersion: item.expectedVersion,
                }
            );

            updatedRows.push(row);
        }

        const summary = await buildReviewSummary(
            db,
            userId,
            batch,
            integrityPolicy
        );

        return {
            action: input.action,
            updatedCount: updatedRows.length,
            rows: updatedRows,
            summary,
        };
    }, {
        maxWait: 10000,
        timeout: 60000,
    });
}