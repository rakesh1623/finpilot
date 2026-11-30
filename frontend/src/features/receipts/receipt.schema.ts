
import { z } from "zod";

export const MAX_RECEIPT_FILE_SIZE =
    5 * 1024 * 1024;

export const ALLOWED_RECEIPT_TYPES = [
    "image/jpeg",
    "image/png",
    "image/webp",
];

export const receiptFileSchema = z
    .custom<File>(
        (value) =>
            typeof File !== "undefined" &&
            value instanceof File,
        "Please select a receipt image"
    )
    .refine(
        (file) => file.size > 0,
        "The selected image is empty"
    )
    .refine(
        (file) =>
            file.size <= MAX_RECEIPT_FILE_SIZE,
        "Image size must not exceed 5 MB"
    )
    .refine(
        (file) =>
            ALLOWED_RECEIPT_TYPES.includes(
                file.type
            ),
        "Only JPEG, PNG and WebP images are supported"
    );

export const receiptUploadSchema = z.object({
    file: receiptFileSchema,
});

export type ReceiptUploadFormValues =
    z.infer<typeof receiptUploadSchema>;

const amountSchema = z
    .string()
    .trim()
    .regex(
        /^(?:0|[1-9]\d{0,11})(?:\.\d{1,2})?$/,
        "Enter a valid amount with at most 2 decimal places"
    )
    .refine(
        (value) => Number(value) > 0,
        "Amount must be greater than zero"
    );

const dateSchema = z
    .string()
    .regex(
        /^\d{4}-\d{2}-\d{2}$/,
        "Enter a valid date"
    )
    .refine((value) => {
        const date = new Date(
            `${value}T00:00:00.000Z`
        );

        return (
            !Number.isNaN(date.getTime()) &&
            date.toISOString().slice(0, 10) === value
        );
    }, "Enter a valid calendar date");

export const receiptReviewSchema = z.object({
    amount: amountSchema,

    currency: z.literal("INR"),

    date: dateSchema,

    merchant: z
        .string()
        .trim()
        .max(100, "Merchant name is too long"),

    description: z
        .string()
        .trim()
        .min(1, "Description is required")
        .max(200, "Description is too long"),

    type: z.enum(["INCOME", "EXPENSE"]),

    categoryId: z.union([
        z.literal(""),
        z.string().uuid("Invalid category"),
    ]),
});

export type ReceiptReviewFormValues =
    z.infer<typeof receiptReviewSchema>;
