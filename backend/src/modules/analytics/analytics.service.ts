
import {
    money, percentage, sumMoney, subtractMoney,
    toPaise, formatPaise, budgetMetrics,
} from "../../utils/financial-math.js";
import { compareMoney } from "../../utils/financial-summary.js";
import { readCategorySpending, readMonthlyGroups, readBudgetSpending, readRecentTransactions } from "../queries/financial-read-models.js";

import {
    getCashFlowSummary,
} from "./cash-flow.service.js";

type Period = {
    month: number;
    year: number;
};

const ZERO = "0.00";
const CURRENCY = "INR";

function monthRange(year: number, month: number) {
    return {
        gte: new Date(Date.UTC(year, month - 1, 1)),
        lt: new Date(Date.UTC(year, month, 1)),
    };
}

export async function getOverview(
    userId: string,
    period: Period
) {
    const range = monthRange(
        period.year,
        period.month
    );

    // One grouped query gives ordinary totals and cash flow from the same snapshot.
    const cashFlow = await getCashFlowSummary(userId, range.gte, range.lt);
    const income = cashFlow.breakdown.find(
        row => row.nature === "REGULAR" && row.type === "INCOME"
    )?.amount ?? ZERO;
    const expenses = cashFlow.breakdown.find(
        row => row.nature === "REGULAR" && row.type === "EXPENSE"
    )?.amount ?? ZERO;
    const netSavings = subtractMoney(income, expenses);

    return {
        period,
        currency: CURRENCY,
        income,
        expenses,
        netSavings,
        // Preserve the existing dashboard number contract for zero income.
        savingsRate: percentage(netSavings, income) ?? 0,
        cashFlow,
    };
}


export async function getCategoryBreakdown(
    userId: string,
    period: Period
) {
    const grouped = await readCategorySpending(userId, period);
    const total = sumMoney(grouped.map(row => row.amount));
    const breakdown = grouped.map(row => ({
        categoryId: row.categoryId,
        categoryName: row.categoryId ? row.categoryName ?? "Unknown" : "Uncategorized",
        amount: money(row.amount),
        transactionCount: row.transactionCount,
        percentage: percentage(row.amount, total) ?? 0,
    }));

    breakdown.sort(
        (a, b) => compareMoney(b.amount, a.amount)
    );

    return {
        period,
        currency: CURRENCY,
        totalExpenses: money(total),
        categories: breakdown,
    };
}

export async function getMonthlyTrends(
    userId: string,
    period: Period & { months: number }
) {
    const end = new Date(
        Date.UTC(period.year, period.month, 1)
    );

    const start = new Date(
        Date.UTC(period.year, period.month - period.months, 1)
    );

    const grouped = await readMonthlyGroups(userId, start, end);

    const result = [];

    for (let i = period.months - 1; i >= 0; i--) {
        const date = new Date(
            Date.UTC(period.year, period.month - 1 - i, 1)
        );

        const year = date.getUTCFullYear();
        const month = date.getUTCMonth() + 1;

        let income = 0n;
        let expenses = 0n;

        for (const row of grouped) {
            const transactionDate = row.monthStart;

            if (
                transactionDate.getUTCFullYear() !== year ||
                transactionDate.getUTCMonth() + 1 !== month
            ) {
                continue;
            }

            const amount = toPaise(row.amount);

            if (row.type === "INCOME") {
                income += amount;
            } else {
                expenses += amount;
            }
        }

        result.push({
            year,
            month,
            label: date.toLocaleString("en-US", {
                month: "short",
                year: "numeric",
                timeZone: "UTC",
            }),
            income: formatPaise(income),
            expenses: formatPaise(expenses),
            netSavings: formatPaise(income - expenses),
        });
    }

    return {
        currency: CURRENCY,
        months: result,
    };
}

export async function getBudgetAnalytics(
    userId: string,
    period: Period
) {
    const budgets = await readBudgetSpending(userId, period);
    const result = budgets.map(budget => ({
        id: budget.id,
        category: { id: budget.categoryId, name: budget.categoryName },
        monthlyLimit: money(budget.monthlyLimit),
        ...budgetMetrics(budget.spent, budget.monthlyLimit),
    }));

    return {
        period,
        currency: CURRENCY,
        budgets: result,
    };
}

export async function getRecentTransactions(
    userId: string,
    limit: number
) {
    return readRecentTransactions(userId, limit);
}
