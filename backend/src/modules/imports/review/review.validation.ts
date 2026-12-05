import { z } from "zod";

export const transactionNatureSchema = z.enum([
    "REGULAR",
    "TRANSFER",
    "INVESTMENT",
    "REFUND",
    "DEBT_REPAYMENT",
    "LOAN_PROCEEDS",
    "CASH_WITHDRAWAL",
    "UNKNOWN",
]);

export const paymentMethodSchema = z.enum([
    "UPI",
    "NEFT",
    "IMPS",
    "RTGS",
    "ACH",
    "CARD",
    "ATM",
    "CHEQUE",
    "CASH",
    "BANK_TRANSFER",
    "OTHER",
    "UNKNOWN",
]);

export const reviewParamsSchema = z.object({
    batchId: z.string().uuid(),
    rowId: z.string().uuid(),
});

export const reviewBatchParamsSchema = z.object({
    batchId: z.string().uuid(),
});

export const reviewQuerySchema = z.object({
    page: z.coerce.number().int().min(1).default(1),

    limit: z.coerce.number()
        .int()
        .min(1)
        .max(100)
        .default(20),

    reviewStatus: z.enum([
        "PENDING",
        "APPROVED",
        "EXCLUDED",
    ]).optional(),

    nature: transactionNatureSchema.optional(),

    duplicateMatch: z.enum([
        "NONE",
        "EXACT",
        "POSSIBLE",
    ]).optional(),

    search: z.string().trim().max(100).optional(),
});

export const reviewChangesSchema = z.object({
    description: z.string().trim().min(1).max(500).optional(),

    merchant: z.string()
        .trim()
        .min(1)
        .max(200)
        .nullable()
        .optional(),

    categoryId: z.string().uuid().nullable().optional(),

    nature: transactionNatureSchema.optional(),

    paymentMethod: paymentMethodSchema.optional(),
}).strict();

// Every persisted review is a complete, strictly allowlisted effective snapshot.
export const storedReviewDataSchema = reviewChangesSchema.required();

export const reviewActionSchema = z.object({
    action: z.enum([
        "SAVE",
        "APPROVE",
        "EXCLUDE",
        "RESET",
    ]),

    expectedVersion: z.number().int().min(0),

    changes: reviewChangesSchema.optional(),

    duplicateResolution: z.enum([
        "KEEP",
        "EXCLUDE",
    ]).optional(),
}).strict();

export const bulkReviewSchema = z.object({
    action: z.enum([
        "APPROVE",
        "EXCLUDE",
        "RESET",
    ]),

    rows: z.array(
        z.object({
            rowId: z.string().uuid(),
            expectedVersion: z.number().int().min(0),
        }).strict()
    ).min(1).max(100),
}).strict().superRefine((value, ctx) => {
    const ids = value.rows.map(row => row.rowId);

    if (new Set(ids).size !== ids.length) {
        ctx.addIssue({
            code: "custom",
            path: ["rows"],
            message: "Duplicate row IDs are not allowed",
        });
    }
});

export type ReviewQuery =
    z.infer<typeof reviewQuerySchema>;

export type ReviewAction =
    z.infer<typeof reviewActionSchema>;

export type BulkReview =
    z.infer<typeof bulkReviewSchema>;

export type ReviewChanges =
    z.infer<typeof reviewChangesSchema>;