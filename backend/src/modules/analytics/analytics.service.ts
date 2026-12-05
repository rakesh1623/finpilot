
import {
    money, percentage, sumMoney, subtractMoney,
    toPaise, formatPaise, budgetMetrics,
} from "../../utils/financial-math.js";
import { compareMoney } from "../../utils/financial-summary.js";
import { prisma } from "../../lib/prisma.js";
import {
    REGULAR_FINANCIAL_SCOPE,
    REGULAR_EXPENSE_SCOPE,
} from "./financial-scope.js";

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
    const grouped = await prisma.transaction.groupBy({
        by: ["categoryId"],
        where: {
            userId,
            currency: CURRENCY,

            ...REGULAR_EXPENSE_SCOPE,

            transactionDate: monthRange(period.year, period.month),
        },
        _sum: { amount: true },
        _count: { _all: true },
    });

    const categoryIds = grouped
        .map(g => g.categoryId)
        .filter((id): id is string => id !== null);

    const categories = await prisma.category.findMany({
        where: { id: { in: categoryIds } },
        select: { id: true, name: true },
    });

    const names = new Map(
        categories.map(c => [c.id, c.name])
    );

    const total = sumMoney(grouped.map(row => row._sum.amount ?? ZERO));

    const breakdown = grouped.map(row => {
        const amount = row._sum.amount ?? ZERO;

        return {
            categoryId: row.categoryId,
            categoryName: row.categoryId
                ? names.get(row.categoryId) ?? "Unknown"
                : "Uncategorized",
            amount: money(amount),
            transactionCount: row._count._all,
            percentage: percentage(amount, total) ?? 0,
        };
    });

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

    const grouped = await prisma.transaction.groupBy({
        by: ["type", "transactionDate"],
        where: {
            userId,
            currency: CURRENCY,

            ...REGULAR_FINANCIAL_SCOPE,

            transactionDate: { gte: start, lt: end },
        },
        _sum: { amount: true },
    });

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
            const transactionDate = row.transactionDate;

            if (
                transactionDate.getUTCFullYear() !== year ||
                transactionDate.getUTCMonth() + 1 !== month
            ) {
                continue;
            }

            const amount = toPaise(row._sum.amount ?? ZERO);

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
    const budgets = await prisma.budget.findMany({
        where: {
            userId,
            month: period.month,
            year: period.year,
        },
        include: {
            category: {
                select: { id: true, name: true },
            },
        },
    });

    const spending = await prisma.transaction.groupBy({
        by: ["categoryId"],
        where: {
            userId,
            currency: CURRENCY,

            ...REGULAR_EXPENSE_SCOPE,

            transactionDate: monthRange(period.year, period.month),
            categoryId: {
                in: budgets.map(b => b.categoryId),
            },
        },
        _sum: { amount: true },
    });

    const spentByCategory = new Map(
        spending.map(s => [
            s.categoryId,
            s._sum.amount ?? ZERO,
        ])
    );

    const result = budgets.map(budget => {
        const spent =
            spentByCategory.get(budget.categoryId) ?? ZERO;

        return {
            id: budget.id,
            category: budget.category,
            monthlyLimit: money(budget.monthlyLimit),
            ...budgetMetrics(spent, budget.monthlyLimit),
        };
    });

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
    return prisma.transaction.findMany({
        where: { userId },
        take: limit,
        orderBy: [
            { transactionDate: "desc" },
            { createdAt: "desc" },
        ],
        include: {
            category: {
                select: { id: true, name: true },
            },
        },
    });
}
