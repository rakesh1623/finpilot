import type {
    Request,
    Response,
} from "express";

import {
    reviewParamsSchema,
    reviewBatchParamsSchema,
    reviewQuerySchema,
    reviewActionSchema,
    bulkReviewSchema,
} from "./review.validation.js";

import {
    getTransactionReviews,
    reviewTransaction,
    bulkReviewTransactions,
} from "./review.service.js";

export async function getReviews(
    req: Request,
    res: Response
) {
    const { batchId } =
        reviewBatchParamsSchema.parse(req.params);

    const filters =
        reviewQuerySchema.parse(req.query);

    const result = await getTransactionReviews(
        req.user!.userId,
        batchId,
        filters
    );

    res.status(200).json({
        success: true,
        data: result,
    });
}

export async function updateReview(
    req: Request,
    res: Response
) {
    const { batchId, rowId } =
        reviewParamsSchema.parse(req.params);

    const input =
        reviewActionSchema.parse(req.body);

    const result = await reviewTransaction(
        req.user!.userId,
        batchId,
        rowId,
        input
    );

    res.status(200).json({
        success: true,
        message: "Transaction review updated",
        data: result,
    });
}

export async function bulkUpdateReviews(
    req: Request,
    res: Response
) {
    const { batchId } =
        reviewBatchParamsSchema.parse(req.params);

    const input =
        bulkReviewSchema.parse(req.body);

    const result = await bulkReviewTransactions(
        req.user!.userId,
        batchId,
        input
    );

    res.status(200).json({
        success: true,
        message: "Bulk review completed",
        data: result,
    });
}