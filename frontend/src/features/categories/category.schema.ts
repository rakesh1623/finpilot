
import { z } from "zod";

export const categorySchema = z.object({
    name: z
        .string()
        .trim()
        .min(2, "Enter at least 2 characters")
        .max(50, "Maximum 50 characters"),

    type: z.enum(["INCOME", "EXPENSE"]),
});

export type CategoryFormValues =
    z.infer<typeof categorySchema>;
