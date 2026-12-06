
import { randomUUID } from "node:crypto";

import { Prisma } from "../../../generated/prisma/index.js";

import { prisma } from "../../lib/prisma.js";
import { AppError } from "../../utils/AppError.js";

import {
    importRowSchema,
    normalizedImportRowSchema,
    type NormalizedImportRow,
} from "./import.validation.js";

// NEW: Document-level parser
import {
    parseImportDocument,
} from "./source/document-parser.js";

// NEW: Source-aware fingerprint
import {
    generateSourceFingerprint,
} from "./source/source-fingerprint.js";

// NEW: Transaction nature
import type {
    TransactionNature,
} from "./intelligence/intelligence.types.js";

import {
    generateTransactionFingerprint,
} from "./import.fingerprint.js";

import {
    suggestCategory,
} from "./import.categorization.js";

import {
    enrichImportRow,
} from "./intelligence/transaction-enrichment.js";

import {
    confirmStatementImport,
} from "./confirmation/statement-confirm.service.js";

import { getStatementConfirmationPolicy } from "./source/reconciliation-policy.js";

import { sealNewStatement } from "./source/statement-integrity.service.js";
import { buildFallbackIndex, findFallbackMatches, encodeFallbackCandidates, getFallbackIdentity } from "./source/fallback-duplicate.js";
import { loadFallbackIndex } from "./source/fallback-duplicate.service.js";

import { getStagedRowIssue } from "./confirmation/row-consistency.js";
import { requireFinalAccounting } from "./confirmation/row-consistency.service.js";

type DatabaseClient =
    | typeof prisma
    | Prisma.TransactionClient;

type PreparedRow = {
    rowNumber: number;
    rawData: Prisma.InputJsonValue;
    normalizedData: Prisma.InputJsonValue;
    fingerprint: string;
    status: "PENDING" | "DUPLICATE" | "REJECTED";
    errorMessage?: string;

    sourceFingerprint?: string | null;

    sourceMetadata?: Record<string, string>;

    suggestedNature?: TransactionNature;

    reviewStatus?:
    | "NOT_REQUIRED"
    | "PENDING";

    duplicateMatch?:
    | "NONE"
    | "EXACT"
    | "POSSIBLE";
};

type RowStatus =
    | "PENDING"
    | "IMPORTED"
    | "DUPLICATE"
    | "REJECTED"
    | "EXCLUDED";

function normalizeRow(raw: Record<string, string>) {
    return {
        date: (raw.date ?? "").trim(),
        description: (raw.description ?? "").trim(),
        amount: (raw.amount ?? "").trim(),
        type: (raw.type ?? "").trim().toUpperCase(),
        merchant: raw.merchant?.trim() || null,
        category: raw.category?.trim() || null,
        currency: raw.currency?.trim().toUpperCase() || "INR",
    };
}

async function findExistingFingerprints(
    db: DatabaseClient,
    userId: string,
    rows: NormalizedImportRow[]
) {
    if (rows.length === 0) {
        return new Set<string>();
    }

    const fingerprints = rows.map(
        generateTransactionFingerprint
    );

    const dates = [...new Set(
        rows.map((row) => row.date)
    )];

    const dateRanges = dates.map((date) => {
        const start = new Date(`${date}T00:00:00.000Z`);
        const end = new Date(start.getTime() + 86400000);

        return {
            transactionDate: {
                gte: start,
                lt: end,
            },
        };
    });

    const transactions = await db.transaction.findMany({
        where: {
            userId,
            currency: "INR",

            OR: [
                {
                    fingerprint: {
                        in: fingerprints,
                    },
                },
                {
                    fingerprint: null,
                    OR: dateRanges,
                },
            ],
        },

        select: {
            fingerprint: true,
            amount: true,
            description: true,
            merchant: true,
            type: true,
            currency: true,
            transactionDate: true,
        },
    });

    return new Set(
        transactions.map((transaction) =>
            transaction.fingerprint ??
            generateTransactionFingerprint({
                date: transaction.transactionDate
                    .toISOString()
                    .slice(0, 10),

                amount: transaction.amount.toFixed(2),
                description: transaction.description,
                merchant: transaction.merchant,
                type: transaction.type,
                currency: transaction.currency,
            })
        )
    );
}


export async function prepareImport(
    userId: string,
    filename: string,
    buffer: Buffer
) {
    const document = await parseImportDocument(
        userId,
        filename,
        buffer
    );

    const parsedRows = document.rows;

    const isBankStatement =
        document.sourceFormat === "BANK_STATEMENT";

    const categories = await prisma.category.findMany({
        where: {
            OR: [
                { userId },
                { userId: null },
            ],
        },

        select: {
            id: true,
            name: true,
            type: true,
        },
    });

    const preparedRows: PreparedRow[] = [];
    const validRows: NormalizedImportRow[] = [];

    for (const row of parsedRows) {
        const result = importRowSchema.safeParse(
            normalizeRow(row.rawData)
        );

        if (!result.success) {
            preparedRows.push({
                rowNumber: row.rowNumber,
                rawData: row.rawData,
                normalizedData: {},
                fingerprint: `invalid:${randomUUID()}`,
                status: "REJECTED",

                errorMessage: result.error.issues
                    .map(
                        (issue) =>
                            `${issue.path.join(".")}: ${issue.message}`
                    )
                    .join("; "),
            });

            continue;
        }

        const category = suggestCategory(
            result.data,
            categories
        );

        const normalized: NormalizedImportRow = {
            ...result.data,

            amount: new Prisma.Decimal(
                result.data.amount
            ).toFixed(2),

            category: category?.name ?? null,
            categoryId: category?.id ?? null,
        };

        const fingerprint =
            generateTransactionFingerprint(normalized);

        // NEW: Generate bank transaction
        // classification suggestions.
        const enrichedRawData = enrichImportRow(
            row.rawData,
            normalized.type,
            categories
        );

        const sourceFingerprint =
            isBankStatement
                ? generateSourceFingerprint(
                    document.accountIdentity
                        ?.sourceAccountId ?? null,
                    row.rawData
                )
                : null;

        const suggestedNature =
            enrichedRawData.suggestedNature as
            TransactionNature | undefined;

        validRows.push(normalized);

        preparedRows.push({
            rowNumber: row.rowNumber,

            rawData: enrichedRawData,

            normalizedData: normalized,

            fingerprint,

            sourceFingerprint,

            ...(isBankStatement && {
                sourceMetadata: {
                    originalNarration:
                        row.rawData.sourceDescription ||
                        row.rawData.description ||
                        "",

                    reference:
                        row.rawData.reference ?? "",

                    originalDate:
                        row.rawData.date ?? "",

                    originalAmount:
                        normalized.amount,

                    originalType:
                        normalized.type,

                    currency:
                        normalized.currency,

                    balance:
                        row.rawData.balance ?? "",

                    sourcePage:
                        row.rawData.sourcePage ?? "",

                    sourceEndPage:
                        row.rawData.sourceEndPage ?? "",
                },

                suggestedNature:
                    suggestedNature ?? "UNKNOWN",

                reviewStatus: "PENDING",

                duplicateMatch: "NONE",
            }),


            status: "PENDING",
        });
    }

    const existingFingerprints =
        await findExistingFingerprints(
            prisma,
            userId,
            validRows
        );


    const sourceFingerprints = [
        ...new Set(
            preparedRows
                .map(
                    (row) => row.sourceFingerprint
                )
                .filter(
                    (value): value is string =>
                        typeof value === "string"
                )
        ),
    ];

    const existingSourceTransactions =
        sourceFingerprints.length > 0
            ? await prisma.transaction.findMany({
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

    const existingSourceFingerprints =
        new Set(
            existingSourceTransactions.map(
                (transaction) =>
                    transaction.sourceFingerprint
            )
        );

    const sourceOccurrences =
        new Map<string, number>();

    for (const row of preparedRows) {
        if (row.sourceFingerprint) {
            sourceOccurrences.set(
                row.sourceFingerprint,

                (
                    sourceOccurrences.get(
                        row.sourceFingerprint
                    ) ?? 0
                ) + 1
            );
        }
    }



    const sourceAccountId = document.accountIdentity?.sourceAccountId ?? null;
    const historicalFallbackIndex = isBankStatement
        ? await loadFallbackIndex(prisma, userId, sourceAccountId)
        : buildFallbackIndex([]);
    const stagedFallbackIndex = isBankStatement
        ? buildFallbackIndex(preparedRows.filter(row => row.status !== "REJECTED").map(row => ({
            id: String(row.rowNumber), sourceAccountId,
            sourceFingerprint: row.sourceFingerprint ?? null,
            sourceMetadata: row.sourceMetadata,
        })))
        : buildFallbackIndex([]);

    const seenFingerprints = new Set<string>();

    for (const row of preparedRows) {
        if (row.status === "REJECTED") {
            continue;
        }

        if (isBankStatement) {
            const sourceKey =
                row.sourceFingerprint;

            const source = { sourceAccountId, sourceFingerprint: sourceKey ?? null, sourceMetadata: row.sourceMetadata };
            const historicalMatches = findFallbackMatches(source, historicalFallbackIndex);
            const stagedMatches = findFallbackMatches(source, stagedFallbackIndex, String(row.rowNumber));
            // Bind the set of candidates known at upload time into the existing HMAC snapshot.
            row.rawData = {
                ...(row.rawData as Record<string, string>),
                fallbackCandidateIds: encodeFallbackCandidates(historicalMatches.map(match => match.id)),
            };

            // Identical source identities appearing
            // more than once in the same statement
            // are ambiguous and require review.
            if (
                sourceKey &&
                (sourceOccurrences.get(sourceKey) ?? 0) > 1
            ) {
                row.duplicateMatch = "POSSIBLE";

                row.errorMessage =
                    "Repeated source identity requires review";

                continue;
            }

            // Strong source match to an already
            // confirmed financial transaction.
            if (
                sourceKey &&
                existingSourceFingerprints.has(
                    sourceKey
                )
            ) {
                row.status = "DUPLICATE";

                row.duplicateMatch = "EXACT";

                row.errorMessage =
                    "Matching bank transaction already exists";

                continue;
            }

            if (historicalMatches.length || stagedMatches.length) {
                row.duplicateMatch = "POSSIBLE";
                const narrationCount = historicalMatches.filter(match => match.narrationMatches).length;
                row.errorMessage = `Secondary match: ${historicalMatches.length} existing transaction(s) (${narrationCount} with matching narration), ${stagedMatches.length} other row(s) in this statement. Compare the original date, amount, direction and running balance (${row.sourceMetadata?.balance ?? "unavailable"}) before keeping or excluding.`;
                seenFingerprints.add(row.fingerprint);
                continue;
            }

            // Legacy matches are possible duplicates,
            // not definitive bank transaction identity.
            if (
                !sourceKey ||
                existingFingerprints.has(
                    row.fingerprint
                ) ||
                seenFingerprints.has(
                    row.fingerprint
                )
            ) {
                row.duplicateMatch = "POSSIBLE";

                row.errorMessage =
                    !sourceKey
                        ? (getFallbackIdentity(source)
                            ? "No reliable bank reference. No secondary match was found; verify this transaction before keeping it."
                            : "Insufficient source identity or running balance for secondary matching. Verify this transaction manually before keeping it.")
                        : "Legacy transaction similarity requires review";
            }

            seenFingerprints.add(
                row.fingerprint
            );

            continue;
        }

        // Preserve existing template behavior.
        if (
            existingFingerprints.has(
                row.fingerprint
            )
        ) {
            row.status = "DUPLICATE";

            row.duplicateMatch = "EXACT";

            row.errorMessage =
                "Matching transaction already exists";

        } else if (
            seenFingerprints.has(
                row.fingerprint
            )
        ) {
            row.status = "DUPLICATE";

            row.duplicateMatch = "EXACT";

            row.errorMessage =
                "Duplicate transaction within uploaded file";
        }

        seenFingerprints.add(
            row.fingerprint
        );
    }


    // Seal the original staged rows after duplicate classification, before persistence.
    const batchId = randomUUID();
    const sourceIntegritySeal = isBankStatement
        ? sealNewStatement({
            id: batchId,
            userId,
            totalRows: preparedRows.length,
            sourceFormat: document.sourceFormat,
            documentType: document.documentType,
            sourceBank: document.bank,
            sourceAccountId: document.accountIdentity?.sourceAccountId ?? null,
            sourceAccountLast4: document.accountIdentity?.last4 ?? null,
            fileHash: document.fileHash,
            reconciliation: document.reconciliation,
        }, preparedRows)
        : null;

    const batch = await prisma.importBatch.create({
        data: {
            id: batchId,
            sourceIntegritySeal,
            userId,
            filename,
            status: "REVIEW",
            totalRows: preparedRows.length,

            rows: {
                createMany: {
                    data: preparedRows,
                },
            },

            documentType: document.documentType,

            sourceFormat: document.sourceFormat,

            sourceBank: document.bank,

            sourceAccountId:
                document.accountIdentity?.sourceAccountId
                ?? null,

            sourceAccountLast4:
                document.accountIdentity?.last4
                ?? null,

            fileHash: document.fileHash,

            ...(document.reconciliation && {
                reconciliation: {
                    ...document.reconciliation,
                },
            }),
        },
    });

    return {
        batch,

        summary: {
            totalRows: preparedRows.length,

            readyToImport: preparedRows.filter(
                (row) => row.status === "PENDING"
            ).length,

            duplicates: preparedRows.filter(
                (row) => row.status === "DUPLICATE"
            ).length,

            rejected: preparedRows.filter(
                (row) => row.status === "REJECTED"
            ).length,

            imported: 0,
        },
    };
}

async function getOwnedBatch(
    userId: string,
    batchId: string
) {
    const batch = await prisma.importBatch.findFirst({
        where: {
            id: batchId,
            userId,
        },
    });

    if (!batch) {
        throw new AppError(404, "Import batch not found");
    }

    return batch;
}

export async function getImportPreview(
    userId: string,
    batchId: string,
    filters: {
        page: number;
        limit: number;
        status?: RowStatus;
    }
) {
    return prisma.$transaction(async (tx) => {
        const batch = await tx.importBatch.findFirst({ where: { id: batchId, userId } });
        if (!batch) throw new AppError(404, "Import batch not found");

        const reviewWhere = {
            importBatchId: batchId,

            importBatch: {
                userId,
            },

            status: "PENDING" as const,
        };

        const [
            pendingReview,
            approvedRows,
            excludedRows,
            possibleDuplicates,
            exactDuplicates,
        ] = await Promise.all([
            tx.transactionImport.count({
                where: {
                    ...reviewWhere,
                    reviewStatus: batch.sourceFormat === "BANK_STATEMENT"
                        ? { notIn: ["APPROVED", "EXCLUDED"] }
                        : "PENDING",
                },
            }),

            tx.transactionImport.count({
                where: {
                    ...reviewWhere,
                    reviewStatus: "APPROVED",
                },
            }),

            tx.transactionImport.count({
                where: {
                    ...reviewWhere,
                    reviewStatus: "EXCLUDED",
                },
            }),

            tx.transactionImport.count({
                where: {
                    ...reviewWhere,
                    duplicateMatch: "POSSIBLE",
                },
            }),

            tx.transactionImport.count({
                where: {
                    importBatchId: batchId,
                    importBatch: { userId },

                    duplicateMatch: "EXACT",
                },
            }),
        ]);

        const where: Prisma.TransactionImportWhereInput = {
            importBatchId: batchId,
            importBatch: { userId },

            ...(filters.status && {
                status: filters.status,
            }),
        };

        const [rows, total, counts, statementRow] =
            await Promise.all([
                tx.transactionImport.findMany({
                    where,
                    skip: (filters.page - 1) * filters.limit,
                    take: filters.limit,
                    orderBy: { rowNumber: "asc" },
                }),

                tx.transactionImport.count({
                    where,
                }),

                tx.transactionImport.groupBy({
                    by: ["status"],
                    where: {
                        importBatchId: batchId,
                        importBatch: { userId },
                    },
                    _count: { _all: true },
                }),

                tx.transactionImport.findFirst({
                    where: {
                        importBatchId: batchId,

                        importBatch: {
                            userId,
                        },

                        rawData: {
                            path: ["statementReviewRequired"],
                            equals: "true",
                        },
                    },

                    select: {
                        id: true,
                    },
                }),
            ]);

        function countStatus(status: RowStatus) {
            return counts.find(
                (item) => item.status === status
            )?._count._all ?? 0;
        }

        return {
            batch,

            statementReviewRequired:
                batch.status === "REVIEW" &&
                (
                    batch.sourceFormat === "BANK_STATEMENT" ||
                    Boolean(statementRow)
                ),
            reviewSummary: {
                pendingReview,
                approvedRows,
                excludedRows,
                possibleDuplicates,
                exactDuplicates,
            },
            summary: {
                totalRows: batch.totalRows,

                readyToImport:
                    batch.sourceFormat === "BANK_STATEMENT"
                        ? approvedRows
                        : countStatus("PENDING"),

                duplicates: countStatus("DUPLICATE"),

                rejected: countStatus("REJECTED"),

                imported: countStatus("IMPORTED"),

                excluded: countStatus("EXCLUDED"),
            },

            rows,

            pagination: {
                page: filters.page,
                limit: filters.limit,
                total,
                totalPages: Math.ceil(total / filters.limit),
            },
        };
    }, {
        isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
        maxWait: 10000,
        timeout: 15000,
    });
}

export async function listImports(
    userId: string,
    page: number,
    limit: number
) {
    return prisma.$transaction(
        async (tx) => {
            const where = { userId };

            const [imports, total] = await Promise.all([
                tx.importBatch.findMany({
                    where,
                    skip: (page - 1) * limit,
                    take: limit,

                    orderBy: [
                        { createdAt: "desc" },
                        { id: "desc" },
                    ],
                }),

                tx.importBatch.count({ where }),
            ]);

            const batchIds = imports.map(
                batch => batch.id
            );

            // Aggregate row counts for all batches
            // displayed on the current history page.
            const counts = batchIds.length
                ? await tx.transactionImport.groupBy({
                    by: [
                        "importBatchId",
                        "status",
                        "reviewStatus",
                    ],

                    where: {
                        importBatchId: {
                            in: batchIds,
                        },

                        importBatch: {
                            userId,
                        },
                    },

                    _count: {
                        _all: true,
                    },
                })
                : [];

            const enrichedImports = imports.map(batch => {
                const rows = counts.filter(
                    row => row.importBatchId === batch.id
                );

                function countStatus(status: RowStatus) {
                    return rows
                        .filter(row => row.status === status)
                        .reduce(
                            (sum, row) =>
                                sum + row._count._all,
                            0
                        );
                }

                function countReviewStatus(
                    reviewStatus: "APPROVED" | "EXCLUDED"
                ) {
                    return rows
                        .filter(
                            row =>
                                row.status === "PENDING" &&
                                row.reviewStatus === reviewStatus
                        )
                        .reduce(
                            (sum, row) =>
                                sum + row._count._all,
                            0
                        );
                }

                const isBankStatement =
                    batch.sourceFormat === "BANK_STATEMENT";

                const approved = isBankStatement
                    ? countReviewStatus("APPROVED")
                    : 0;

                const excludedInReview = isBankStatement
                    ? countReviewStatus("EXCLUDED")
                    : 0;

                const pending = Math.max(
                    0,
                    countStatus("PENDING") -
                    approved -
                    excludedInReview
                );

                const imported =
                    countStatus("IMPORTED");

                const excluded =
                    countStatus("EXCLUDED") +
                    excludedInReview;

                const duplicates =
                    countStatus("DUPLICATE");

                const rejected =
                    countStatus("REJECTED");

                const reviewableRows =
                    pending +
                    approved +
                    excluded +
                    imported;

                const reviewedRows =
                    approved +
                    excluded +
                    imported;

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
                    ...batch,

                    historySummary: {
                        approved,
                        pending,
                        imported,
                        excluded,
                        duplicates,
                        rejected,

                        progressPercentage:
                            isBankStatement
                                ? progressPercentage
                                : null,
                    },
                };
            });

            return {
                imports: enrichedImports,

                pagination: {
                    page,
                    limit,
                    total,

                    totalPages: Math.ceil(
                        total / limit
                    ),
                },
            };
        },

        {
            isolationLevel:
                Prisma.TransactionIsolationLevel.RepeatableRead,

            maxWait: 10000,
            timeout: 15000,
        }
    );
}
export async function confirmImport(
    userId: string,
    batchId: string
) {
    return prisma.$transaction(
        async (tx) => {
            const locked = await tx.$queryRaw<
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
            const batch = await tx.importBatch.findFirst({
                where: {
                    id: batchId,
                    userId,
                },
            });

            if (!batch) {
                throw new AppError(
                    404,
                    "Import batch not found"
                );
            }

            if (batch.status === "COMPLETED") {
                return {
                    batch,
                    importedRows: batch.importedRows,
                    alreadyCompleted: true,
                };
            }

            // Only review-stage batches can be confirmed.
            if (batch.status !== "REVIEW") {
                throw new AppError(
                    409,
                    "Import is not available for confirmation"
                );
            }

            // Enforce the persisted reconciliation report under the batch lock,
            // before claiming the batch or creating financial records.
            if (batch.sourceIntegritySeal && batch.sourceFormat !== "BANK_STATEMENT") {
                throw new AppError(409, "Statement source format does not match its integrity seal");
            }

            if (batch.sourceFormat === "BANK_STATEMENT") {
                const policy = getStatementConfirmationPolicy(
                    batch.reconciliation,
                    batch.totalRows
                );

                if (!policy.allowed) {
                    throw new AppError(
                        409,
                        policy.blockReason ?? "Statement reconciliation blocks confirmation"
                    );
                }
            }

            // Temporarily prevent unclassified bank statements
            // from being imported into financial transactions.
            const statementRow =
                await tx.transactionImport.findFirst({
                    where: {
                        importBatchId: batchId,

                        rawData: {
                            path: ["statementReviewRequired"],
                            equals: "true",
                        },
                    },

                    select: {
                        id: true,
                    },
                });

            if (
                statementRow &&
                batch.sourceFormat !== "BANK_STATEMENT"
            ) {
                throw new AppError(
                    409,
                    "Legacy bank statement detected. Please upload the statement again."
                );
            }

            // Atomically claim this batch for confirmation.
            const claimed = await tx.importBatch.updateMany({
                where: {
                    id: batchId,
                    userId,
                    status: "REVIEW",
                },

                data: {
                    status: "PROCESSING",
                },
            });

            if (claimed.count === 0) {
                throw new AppError(
                    409,
                    "Import is not available for confirmation"
                );
            }

            if (
                batch.sourceFormat === "BANK_STATEMENT"
            ) {
                return confirmStatementImport(
                    tx,
                    userId,
                    batch
                );
            }

            const sourceRows = await tx.transactionImport.findMany({
                where: { importBatchId: batchId, importBatch: { userId } },
                orderBy: { rowNumber: "asc" },
            });
            const stagedIssue = getStagedRowIssue(batch.totalRows, sourceRows, false);
            if (stagedIssue) throw new AppError(409, stagedIssue);
            const pendingRows = sourceRows.filter(row => row.status === "PENDING");

            const normalizedRows = pendingRows.map((row) => ({
                row,

                data: normalizedImportRowSchema.parse(
                    row.normalizedData
                ),
            }));

            // Recheck duplicates because transactions may
            // have been created after the preview.
            const existingFingerprints =
                await findExistingFingerprints(
                    tx,
                    userId,
                    normalizedRows.map((item) => item.data)
                );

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

            const duplicateIds: string[] = [];

            const candidates: {
                rowId: string;
                transaction: Prisma.TransactionCreateManyInput;
            }[] = [];

            for (const item of normalizedRows) {
                const { row, data } = item;

                const fingerprint =
                    generateTransactionFingerprint(data);

                if (existingFingerprints.has(fingerprint)) {
                    duplicateIds.push(row.id);
                    continue;
                }

                const categoryId =
                    data.categoryId &&
                        categoryMap.get(data.categoryId) === data.type
                        ? data.categoryId
                        : null;

                candidates.push({
                    rowId: row.id,

                    transaction: {
                        id: randomUUID(),
                        userId,
                        categoryId,
                        amount: data.amount,
                        description: data.description,
                        merchant: data.merchant,
                        type: data.type,
                        currency: data.currency,

                        transactionDate: new Date(
                            `${data.date}T00:00:00.000Z`
                        ),

                        fingerprint,
                    },
                });

                existingFingerprints.add(fingerprint);
            }

            let importedCount = 0;
            const importedLinks = new Map<string, string>();

            if (candidates.length > 0) {
                const result = await tx.transaction.createMany({
                    data: candidates.map(
                        (item) => item.transaction
                    ),

                    skipDuplicates: true,
                });

                importedCount = result.count;

                // Identify exactly which generated IDs
                // were successfully inserted.
                const inserted = await tx.transaction.findMany({
                    where: {
                        userId,

                        id: {
                            in: candidates.map(
                                (item) => item.transaction.id!
                            ),
                        },
                    },

                    select: { id: true },
                });

                const insertedIds = new Set(
                    inserted.map((item) => item.id)
                );

                const importedCandidates = candidates.filter(
                    (item) =>
                        insertedIds.has(item.transaction.id!)
                );

                // Link each successful import row to its
                // actual transaction.
                for (const item of importedCandidates) {
                    importedLinks.set(item.rowId, item.transaction.id!);
                    await tx.transactionImport.update({
                        where: {
                            id: item.rowId,
                            importBatchId: batchId,
                            importBatch: { userId },
                        },

                        data: {
                            status: "IMPORTED",
                            transactionId: item.transaction.id,
                            errorMessage: null,
                        },
                    });
                }

                const skipped = candidates.filter(item => !insertedIds.has(item.transaction.id!));
                if (skipped.length) {
                    const fingerprints = skipped.map(item => item.transaction.fingerprint!);
                    const matches = await tx.transaction.findMany({
                        where: { userId, fingerprint: { in: fingerprints } },
                        select: { fingerprint: true },
                    });
                    const verified = new Set(matches.map(item => item.fingerprint));
                    for (const item of skipped) {
                        if (!verified.has(item.transaction.fingerprint!)) {
                            throw new AppError(409, "Unexpected transaction insertion conflict");
                        }
                        duplicateIds.push(item.rowId);
                    }
                }
            }

            if (duplicateIds.length > 0) {
                await tx.transactionImport.updateMany({
                    where: {
                        importBatchId: batchId,
                        importBatch: { userId },
                        id: { in: duplicateIds },
                    },

                    data: {
                        status: "DUPLICATE",
                        errorMessage:
                            "Matching transaction exists at confirmation",
                    },
                });
            }

            const finalCounts = await requireFinalAccounting(
                tx, batch, sourceRows, importedLinks, duplicateIds, importedCount
            );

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
                importedRows: importedCount,
                alreadyCompleted: false,
            };
        },

        {
            isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
            maxWait: 10000,
            timeout: 60000,
        }
    );
}


export async function cancelImport(
    userId: string,
    batchId: string
) {
    const batch = await getOwnedBatch(
        userId,
        batchId
    );

    if (batch.status !== "REVIEW") {
        throw new AppError(
            409,
            "Only unconfirmed imports can be cancelled"
        );
    }

    const result = await prisma.importBatch.deleteMany({
        where: {
            id: batchId,
            userId,
            status: "REVIEW",
        },
    });

    if (result.count === 0) {
        throw new AppError(
            409,
            "Import is no longer available for cancellation"
        );
    }

    return {
        id: batchId,
    };
}
