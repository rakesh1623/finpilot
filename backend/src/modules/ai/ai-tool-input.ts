import { z } from "zod";
import { isFinancialToolName, parseBoundedToolArguments } from "./ai-security.js";
import {
    toolPeriodSchema, compareSpendingSchema, spendingTrendsSchema,
    searchTransactionsSchema, topExpensesSchema,
} from "./ai.validation.js";

type ParsedFinancialToolInput =
    | { name: "get_financial_overview" | "get_category_spending" | "get_budget_status" | "get_budget_recommendations"; input: z.infer<typeof toolPeriodSchema> }
    | { name: "compare_monthly_spending"; input: z.infer<typeof compareSpendingSchema> }
    | { name: "get_spending_trends" | "get_savings_analysis"; input: z.infer<typeof spendingTrendsSchema> }
    | { name: "search_transactions"; input: z.infer<typeof searchTransactionsSchema> }
    | { name: "get_top_expenses"; input: z.infer<typeof topExpensesSchema> };

// Each name is paired with exactly one strict schema. No user ID is accepted.
export function parseFinancialToolInput(name: unknown, rawArguments: unknown): ParsedFinancialToolInput | null {
    if (!isFinancialToolName(name)) return null;
    const parsed = parseBoundedToolArguments(rawArguments);
    if (!parsed) return null;
    try {
        switch (name) {
            case "get_financial_overview":
            case "get_category_spending":
            case "get_budget_status":
            case "get_budget_recommendations":
                return { name, input: toolPeriodSchema.parse(parsed) };
            case "compare_monthly_spending":
                return { name, input: compareSpendingSchema.parse(parsed) };
            case "get_spending_trends":
            case "get_savings_analysis":
                return { name, input: spendingTrendsSchema.parse(parsed) };
            case "search_transactions":
                return { name, input: searchTransactionsSchema.parse(parsed) };
            case "get_top_expenses":
                return { name, input: topExpensesSchema.parse(parsed) };
        }
    } catch (error) {
        if (error instanceof z.ZodError) return null;
        throw error;
    }
    return null;
}
