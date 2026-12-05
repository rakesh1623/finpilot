
import { Prisma } from "../../../generated/prisma/index.js";
import { prisma } from "../../lib/prisma.js";
import { REGULAR_EXPENSE_SCOPE } from "../analytics/financial-scope.js";
import {
    money, sumMoney, subtractMoney, averageMoney,
    percentage, percentageChange, isAtLeastPercent,
} from "../../utils/financial-math.js";
import {
    compareMoney, compareAbsoluteMoney, summarizeFinancialGroups,
} from "../../utils/financial-summary.js";
import {
    getCategoryBreakdown,
    getMonthlyTrends,
    getBudgetAnalytics,
} from "../analytics/analytics.service.js";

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

export async function compareMonthlySpending(
    userId: string,
    input: {
        baseMonth: number;
        baseYear: number;
        targetMonth: number;
        targetYear: number;
    }
) {
    const basePeriod = {
        month: input.baseMonth,
        year: input.baseYear,
    };

    const targetPeriod = {
        month: input.targetMonth,
        year: input.targetYear,
    };

    const [base, target] = await Promise.all([
        getCategoryBreakdown(userId, basePeriod),
        getCategoryBreakdown(userId, targetPeriod),
    ]);

    const previous = base.totalExpenses;
    const current = target.totalExpenses;

    const categories = new Map<
        string | null,
        {
            categoryName: string;
            previous: string;
            current: string;
        }
    >();

    for (const item of base.categories) {
        categories.set(item.categoryId, {
            categoryName: item.categoryName,
            previous: item.amount,
            current: ZERO,
        });
    }

    for (const item of target.categories) {
        const existing = categories.get(item.categoryId);

        if (existing) {
            existing.current = item.amount;
        } else {
            categories.set(item.categoryId, {
                categoryName: item.categoryName,
                previous: ZERO,
                current: item.amount,
            });
        }
    }

    const categoryChanges = Array.from(
        categories.entries()
    ).map(([categoryId, item]) => ({
        categoryId,
        categoryName: item.categoryName,
        previousSpending: money(item.previous),
        currentSpending: money(item.current),
        difference: subtractMoney(item.current, item.previous),
        percentageChange: percentageChange(
            item.previous,
            item.current
        ),
    }));

    categoryChanges.sort((a, b) => compareAbsoluteMoney(b.difference, a.difference));

    return {
        currency: CURRENCY,
        basePeriod,
        targetPeriod,
        previousExpenses: money(previous),
        currentExpenses: money(current),
        difference: subtractMoney(current, previous),
        percentageChange: percentageChange(previous, current),
        direction: compareMoney(current, previous) > 0
            ? "INCREASED"
            : compareMoney(current, previous) < 0
                ? "DECREASED"
                : "UNCHANGED",
        categoryChanges,
    };
}


export async function getSpendingTrends(
    userId: string,
    input: Period & { months: number }
) {
    const result = await getMonthlyTrends(userId, input);

    if (result.months.length === 0) throw new Error("Expected at least one month");
    const monthlyExpenses = result.months.map(item => item.expenses);
    const totalExpenses = sumMoney(monthlyExpenses);
    const averageExpenses = averageMoney(monthlyExpenses)!;
    const first = monthlyExpenses[0] ?? ZERO;
    const last = monthlyExpenses[monthlyExpenses.length - 1] ?? ZERO;
    const highestSpendingMonth = result.months.reduce(
        (highest, current) => compareMoney(current.expenses, highest.expenses) > 0
            ? current : highest
    );

    const monthlyChanges = result.months.map(
        (item, index) => ({
            ...item,
            monthOverMonthChange:
                index === 0
                    ? null
                    : percentageChange(
                        monthlyExpenses[index - 1],
                        monthlyExpenses[index]
                    ),
        })
    );

    return {
        currency: CURRENCY,
        totalExpenses: money(totalExpenses),
        averageMonthlyExpenses: averageExpenses,
        overallPercentageChange: percentageChange(first, last),
        highestSpendingMonth,
        months: monthlyChanges,
    };
}



export async function searchFinancialTransactions(
    userId: string,
    input: {
        search: string;
        type: "INCOME" | "EXPENSE" | null;
        month: number | null;
        year: number | null;
        limit: number;
    }
) {
    const search = input.search.trim();

    const normalizedSearch = search
        .toUpperCase()
        .replace(/[\s-]+/g, "_");

    const natureAliases = {
        REGULAR: "REGULAR",
        TRANSFER: "TRANSFER",
        TRANSFERS: "TRANSFER",
        INVESTMENT: "INVESTMENT",
        INVESTMENTS: "INVESTMENT",
        REFUND: "REFUND",
        REFUNDS: "REFUND",
        DEBT_REPAYMENT: "DEBT_REPAYMENT",
        DEBT_REPAYMENTS: "DEBT_REPAYMENT",
        LOAN_PROCEEDS: "LOAN_PROCEEDS",
        CASH_WITHDRAWAL: "CASH_WITHDRAWAL",
        CASH_WITHDRAWALS: "CASH_WITHDRAWAL",
        UNKNOWN: "UNKNOWN",
    } as const;

    const matchedNature = Object.prototype.hasOwnProperty.call(
        natureAliases,
        normalizedSearch
    )
        ? natureAliases[
        normalizedSearch as keyof typeof natureAliases
        ]
        : undefined;

    const where: Prisma.TransactionWhereInput = {
        userId,
        currency: CURRENCY,

        ...(input.type && {
            type: input.type,
        }),

        ...(input.month !== null &&
            input.year !== null && {
            transactionDate: monthRange(
                input.year,
                input.month
            ),
        }),

        ...(matchedNature
            ? {
                nature: matchedNature,
            }
            : {
                OR: [
                    {
                        description: {
                            contains: search,
                            mode: "insensitive",
                        },
                    },
                    {
                        merchant: {
                            contains: search,
                            mode: "insensitive",
                        },
                    },
                    {
                        category: {
                            is: {
                                name: {
                                    contains: search,
                                    mode: "insensitive",
                                },
                            },
                        },
                    },
                ],
            }),
    };

    const [transactions, summary] =
        await prisma.$transaction([
            prisma.transaction.findMany({
                where,
                take: input.limit,
                orderBy: [
                    { transactionDate: "desc" },
                    { id: "desc" },
                ],
                select: {
                    id: true,
                    amount: true,
                    description: true,
                    merchant: true,
                    type: true,

                    // NEW
                    nature: true,
                    paymentMethod: true,

                    transactionDate: true,
                    category: {
                        select: { name: true },
                    },
                },
            }),

            prisma.transaction.groupBy({
                by: ["type", "nature"],
                where,
                _sum: { amount: true },
                _count: { _all: true },
            }),
        ], { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });

    const totals = summarizeFinancialGroups(summary);
    const totalMatches = totals.transactionCount;

    return {
        currency: CURRENCY,
        search: input.search,
        matchedNature: matchedNature ?? null,

        totalMatches,
        returnedCount: transactions.length,
        hasMore: totalMatches > transactions.length,

        // Preserve existing response fields
        totalIncome: totals.inflow,
        totalExpenses: totals.outflow,

        // NEW: Explicit financial terminology
        totalInflow: totals.inflow,
        totalOutflow: totals.outflow,

        regularIncome: totals.regularIncome,
        regularExpenses: totals.regularExpenses,

        netCashFlow: totals.netCashFlow,

        natureBreakdown: totals.breakdown,

        transactions: transactions.map((item) => ({
            ...item,
            amount: money(item.amount),
        })),
    };
}



export async function getTopExpenses(
    userId: string,
    input: Period & { limit: number }
) {
    const transactions = await prisma.transaction.findMany({
        where: {
            userId,
            currency: CURRENCY,

            // NEW: Only ordinary expenses
            ...REGULAR_EXPENSE_SCOPE,

            transactionDate: monthRange(
                input.year,
                input.month
            ),
        },

        take: input.limit,

        orderBy: [
            { amount: "desc" },
            { transactionDate: "desc" },
            { id: "desc" },
        ],

        select: {
            id: true,
            amount: true,
            description: true,
            merchant: true,
            transactionDate: true,
            category: {
                select: { name: true },
            },
        },
    });

    const total = sumMoney(transactions.map(item => item.amount));

    return {
        currency: CURRENCY,

        period: {
            month: input.month,
            year: input.year,
        },

        returnedCount: transactions.length,

        totalOfReturnedExpenses: money(total),

        transactions: transactions.map((item, index) => ({
            rank: index + 1,
            ...item,
            amount: money(item.amount),
        })),
    };
}



export async function getBudgetRecommendations(
    userId: string,
    period: Period
) {
    const [budgetData, categoryData] = await Promise.all([
        getBudgetAnalytics(userId, period),
        getCategoryBreakdown(userId, period),
    ]);

    const recommendations = [];

    for (const budget of budgetData.budgets) {
        if (budget.status === "EXCEEDED") {
            recommendations.push({
                priority: "HIGH",
                type: "BUDGET_EXCEEDED",
                category: budget.category.name,
                monthlyLimit: budget.monthlyLimit,
                spent: budget.spent,
                exceededBy: subtractMoney(budget.spent, budget.monthlyLimit),
                recommendation:
                    "Review remaining discretionary spending in this category.",
            });
        } else if (budget.status === "WARNING") {
            recommendations.push({
                priority: "MEDIUM",
                type: "BUDGET_WARNING",
                category: budget.category.name,
                percentageUsed: budget.percentageUsed,
                remaining: budget.remaining,
                recommendation:
                    "Monitor additional spending to stay within the budget.",
            });
        }
    }

    const budgetedCategoryIds = new Set(
        budgetData.budgets.map(
            (budget) => budget.category.id
        )
    );

    for (const category of categoryData.categories) {
        if (
            category.categoryId &&
            !budgetedCategoryIds.has(category.categoryId) &&
            compareMoney(categoryData.totalExpenses, ZERO) > 0 &&
            isAtLeastPercent(category.amount, categoryData.totalExpenses, 10)
        ) {
            recommendations.push({
                priority: "LOW",
                type: "MISSING_BUDGET",
                category: category.categoryName,
                spent: category.amount,
                percentageOfExpenses: category.percentage,
                recommendation:
                    "Consider setting a monthly budget for this category.",
            });
        }
    }

    const priorityOrder: Record<string, number> = {
        HIGH: 0,
        MEDIUM: 1,
        LOW: 2,
    };

    recommendations.sort(
        (a, b) =>
            priorityOrder[a.priority] -
            priorityOrder[b.priority]
    );

    return {
        period,
        currency: CURRENCY,
        totalRecommendations: recommendations.length,
        recommendations,
    };
}


export async function getSavingsAnalysis(
    userId: string,
    input: Period & { months: number }
) {
    const result = await getMonthlyTrends(userId, input);

    if (result.months.length === 0) throw new Error("Expected at least one month");
    const months = result.months.map(item => {
        const savings = subtractMoney(item.income, item.expenses);
        return {
            ...item,
            netSavings: savings,
            savingsRate: percentage(savings, item.income),
        };
    });

    const totalIncome = sumMoney(months.map(item => item.income));
    const totalExpenses = sumMoney(months.map(item => item.expenses));
    const totalSavings = subtractMoney(totalIncome, totalExpenses);
    const bestSavingsMonth = months.reduce(
        (best, current) => compareMoney(current.netSavings, best.netSavings) > 0
            ? current : best
    );
    const firstSavings = months[0]?.netSavings ?? ZERO;
    const latestSavings = months[months.length - 1]?.netSavings ?? ZERO;

    return {
        currency: CURRENCY,
        totalIncome,
        totalExpenses,
        totalSavings,
        averageMonthlySavings: averageMoney(months.map(item => item.netSavings))!,
        overallSavingsRate: percentage(totalSavings, totalIncome),
        savingsDifference: subtractMoney(latestSavings, firstSavings),
        bestSavingsMonth,
        months,
    };
}
