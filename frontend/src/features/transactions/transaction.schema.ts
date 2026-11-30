
import { z } from "zod";

export const transactionSchema = z.object({
    description: z
        .string()
        .trim()
        .min(1, "Description is required")
        .max(200, "Maximum 200 characters"),

    amount: z
        .string()
        .trim()
        .regex(
            /^(?:0|[1-9]\d{0,11})(?:\.\d{1,2})?$/,
            "Enter a valid amount with up to 2 decimal places"
        )
        .refine(
            (value) => Number(value) > 0,
            "Amount must be greater than zero"
        ),

    type: z.enum(["INCOME", "EXPENSE"]),

    categoryId: z.union([
        z.literal(""),
        z.string().uuid("Invalid category"),
    ]),

    merchant: z
        .string()
        .trim()
        .max(100, "Maximum 100 characters"),

    currency: z
        .string()
        .regex(/^[A-Z]{3}$/, "Invalid currency"),

    transactionDate: z.iso.date(
        "Enter a valid transaction date"
    ),
});

export type TransactionFormValues =
    z.infer<typeof transactionSchema>;

export function getDefaultTransactionValues():
    TransactionFormValues {
    return {
        description: "",
        amount: "",
        type: "EXPENSE",
        categoryId: "",
        merchant: "",
        currency: "INR",
        transactionDate: new Date()
            .toISOString()
            .slice(0, 10),
    };
}
