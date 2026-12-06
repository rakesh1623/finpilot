
import type OpenAI from "openai";
import { isFinancialToolName, type FinancialToolName } from "./ai-security.js";
import { parseFinancialToolInput } from "./ai-tool-input.js";

import {
    getOverview,
    getCategoryBreakdown,
    getBudgetAnalytics,
} from "../analytics/analytics.service.js";

import {
    compareMonthlySpending,
    getSpendingTrends,
    searchFinancialTransactions,
    getTopExpenses,
    getBudgetRecommendations,
    getSavingsAnalysis,
} from "./financial-tools.service.js";

const monthProperty = {
    type: "integer",
    description: "Calendar month from 1 to 12",
};

const yearProperty = {
    type: "integer",
    description: "Four-digit calendar year",
};

const limitProperty = {
    type: "integer",
    description: "Number of records to return, from 1 to 20",
};

const periodProperties = {
    month: monthProperty,
    year: yearProperty,
};

const trendsProperties = {
    ...periodProperties,
    months: {
        type: "integer",
        description:
            "Number of months, from 2 to 24, ending at the specified month",
    },
};

function defineTool(
    name: FinancialToolName,
    description: string,
    properties: Record<string, unknown>
): OpenAI.Responses.Tool {
    return {
        type: "function",
        name,
        description,
        strict: true,
        parameters: {
            type: "object",
            properties,
            required: Object.keys(properties),
            additionalProperties: false,
        },
    };
}

export const financialTools: OpenAI.Responses.Tool[] = [
    defineTool(
        "get_financial_overview",
        "Get income, expenses, net savings and savings rate for one month.",
        periodProperties
    ),

    defineTool(
        "get_category_spending",
        "Get expense totals grouped by category for one month.",
        periodProperties
    ),

    defineTool(
        "get_budget_status",
        "Get budget limits, spending, remaining amounts and utilization.",
        periodProperties
    ),

    defineTool(
        "compare_monthly_spending",
        "Compare expenses between two months. Returns exact differences, percentage changes and category-level contributions. Base is the reference month and target is the month being compared.",
        {
            baseMonth: monthProperty,
            baseYear: yearProperty,
            targetMonth: monthProperty,
            targetYear: yearProperty,
        }
    ),

    defineTool(
        "get_spending_trends",
        "Analyze spending across multiple months, including averages, highest-spending month and monthly percentage changes.",
        trendsProperties
    ),

    defineTool(
        "search_transactions",
        "Find transactions by merchant, description or category. Returns matching records and aggregate totals. Use null for both month and year to search all dates.",
        {
            search: {
                type: "string",
                description: "Merchant, description or category keyword",
            },
            type: {
                type: ["string", "null"],
                enum: ["INCOME", "EXPENSE", null],
                description: "Transaction type or null for both types",
            },
            month: {
                type: ["integer", "null"],
                description: "Month from 1 to 12, or null",
            },
            year: {
                type: ["integer", "null"],
                description: "Four-digit year, or null",
            },
            limit: limitProperty,
        }
    ),

    defineTool(
        "get_top_expenses",
        "Find the largest individual expense transactions for a month.",
        {
            ...periodProperties,
            limit: limitProperty,
        }
    ),

    defineTool(
        "get_budget_recommendations",
        "Identify exceeded budgets, budget warnings and significant spending categories without budgets.",
        periodProperties
    ),

    defineTool(
        "get_savings_analysis",
        "Analyze recorded income, expenses, net savings and savings rates across multiple months.",
        trendsProperties
    ),
];

export async function executeFinancialTool(
    name: string,
    rawArguments: string,
    userId: string
): Promise<unknown> {
    if (!isFinancialToolName(name)) return { error: "Unknown financial tool" };
    const call = parseFinancialToolInput(name, rawArguments);
    if (!call) return { error: "Invalid tool arguments" };
    switch (call.name) {
        case "get_financial_overview": return getOverview(userId, call.input);
        case "get_category_spending": return getCategoryBreakdown(userId, call.input);
        case "get_budget_status": return getBudgetAnalytics(userId, call.input);
        case "compare_monthly_spending": return compareMonthlySpending(userId, call.input);
        case "get_spending_trends": return getSpendingTrends(userId, call.input);
        case "search_transactions": return searchFinancialTransactions(userId, call.input);
        case "get_top_expenses": return getTopExpenses(userId, call.input);
        case "get_budget_recommendations": return getBudgetRecommendations(userId, call.input);
        case "get_savings_analysis": return getSavingsAnalysis(userId, call.input);
    }
}
