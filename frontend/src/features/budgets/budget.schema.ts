
import { z } from "zod";

export const budgetAmountSchema = z
    .string()
    .trim()
    .regex(
        /^(?:0|[1-9]\d{0,11})(?:\.\d{1,2})?$/,
        "Enter a valid amount with up to 2 decimal places"
    )
    .refine(
        (value) => Number(value) > 0,
        "Budget limit must be greater than zero"
    );

export const budgetSchema = z.object({
    categoryId: z
        .string()
        .uuid("Select a valid expense category"),

    monthlyLimit: budgetAmountSchema,

    month: z
        .number()
        .int()
        .min(1)
        .max(12),

    year: z
        .number()
        .int()
        .min(2000)
        .max(2100),
});

export const updateBudgetSchema = z.object({
    monthlyLimit: budgetAmountSchema,
});

export type BudgetFormValues =
    z.infer<typeof budgetSchema>;

export type UpdateBudgetFormValues =
    z.infer<typeof updateBudgetSchema>;
