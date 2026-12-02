
import { Prisma } from "../../../generated/prisma/index.js";
import { prisma } from "../../lib/prisma.js";
import {
    REGULAR_FINANCIAL_SCOPE,
    REGULAR_EXPENSE_SCOPE,
    REGULAR_INCOME_SCOPE,
} from "../analytics/financial-scope.js";
import {
    getCategoryBreakdown,
    getMonthlyTrends,
    getBudgetAnalytics,
} from "../analytics/analytics.service.js";

type Period = {
    month: number;
    year: number;
};

const ZERO = new Prisma.Decimal(0);
const CURRENCY = "INR";

function money(value: Prisma.Decimal) {
    return value.toFixed(2);
}

function monthRange(year: number, month: number) {
    return {
        gte: new Date(Date.UTC(year, month - 1, 1)),
        lt: new Date(Date.UTC(year, month, 1)),
    };
}

function percentageChange(
    previous: Prisma.Decimal,
    current: Prisma.Decimal
): number | null {
    if (previous.isZero()) {
        return current.isZero() ? 0 : null;
    }

    return Number(
        current
            .minus(previous)
            .div(previous.abs())
            .mul(100)
            .toFixed(2)
    );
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

    const previous = new Prisma.Decimal(base.totalExpenses);
    const current = new Prisma.Decimal(target.totalExpenses);

    const categories = new Map<
        string | null,
        {
            categoryName: string;
            previous: Prisma.Decimal;
            current: Prisma.Decimal;
        }
    >();

    for (const item of base.categories) {
        categories.set(item.categoryId, {
            categoryName: item.categoryName,
            previous: new Prisma.Decimal(item.amount),
            current: ZERO,
        });
    }

    for (const item of target.categories) {
        const existing = categories.get(item.categoryId);

        if (existing) {
            existing.current = new Prisma.Decimal(item.amount);
        } else {
            categories.set(item.categoryId, {
                categoryName: item.categoryName,
                previous: ZERO,
                current: new Prisma.Decimal(item.amount),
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
        difference: money(
            item.current.minus(item.previous)
        ),
        percentageChange: percentageChange(
            item.previous,
            item.current
        ),
    }));

    categoryChanges.sort((a, b) =>
        new Prisma.Decimal(b.difference)
            .abs()
            .comparedTo(
                new Prisma.Decimal(a.difference).abs()
            )
    );

    return {
        currency: CURRENCY,
        basePeriod,
        targetPeriod,
        previousExpenses: money(previous),
        currentExpenses: money(current),
        difference: money(current.minus(previous)),
        percentageChange: percentageChange(previous, current),
        direction: current.greaterThan(previous)
            ? "INCREASED"
            : current.lessThan(previous)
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

    const monthlyExpenses = result.months.map(
        (item) => new Prisma.Decimal(item.expenses)
    );

    const totalExpenses = monthlyExpenses.reduce(
        (sum, value) => sum.plus(value),
        ZERO
    );

    const averageExpenses = totalExpenses.div(
        monthlyExpenses.length
    );

    const first = monthlyExpenses[0] ?? ZERO;

    const last =
        monthlyExpenses[monthlyExpenses.length - 1] ?? ZERO;

    const highestSpendingMonth = result.months.reduce(
        (highest, current) =>
            new Prisma.Decimal(current.expenses).greaterThan(
                new Prisma.Decimal(highest.expenses)
            )
                ? current
                : highest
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
        averageMonthlyExpenses: money(averageExpenses),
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
        ]);

    let totalInflow = new Prisma.Decimal(0);
    let totalOutflow = new Prisma.Decimal(0);

    let regularIncome = new Prisma.Decimal(0);
    let regularExpenses = new Prisma.Decimal(0);

    const natureBreakdown = summary.map((item) => {
        const amount = item._sum.amount ?? ZERO;

        if (item.type === "INCOME") {
            totalInflow = totalInflow.plus(amount);

            if (item.nature === "REGULAR") {
                regularIncome = regularIncome.plus(amount);
            }
        } else {
            totalOutflow = totalOutflow.plus(amount);

            if (item.nature === "REGULAR") {
                regularExpenses = regularExpenses.plus(amount);
            }
        }

        return {
            nature: item.nature,
            type: item.type,
            amount: money(amount),
            transactionCount: item._count._all,
        };
    });

    const totalMatches = summary.reduce(
        (sum, item) => sum + item._count._all,
        0
    );

    return {
        currency: CURRENCY,
        search: input.search,
        matchedNature: matchedNature ?? null,

        totalMatches,
        returnedCount: transactions.length,
        hasMore: totalMatches > transactions.length,

        // Preserve existing response fields
        totalIncome: money(totalInflow),
        totalExpenses: money(totalOutflow),

        // NEW: Explicit financial terminology
        totalInflow: money(totalInflow),
        totalOutflow: money(totalOutflow),

        regularIncome: money(regularIncome),
        regularExpenses: money(regularExpenses),

        netCashFlow: money(
            totalInflow.minus(totalOutflow)
        ),

        natureBreakdown,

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

    const total = transactions.reduce(
        (sum, item) => sum.plus(item.amount),
        ZERO
    );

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
        const spent = new Prisma.Decimal(budget.spent);
        const limit = new Prisma.Decimal(budget.monthlyLimit);

        if (spent.greaterThan(limit)) {
            recommendations.push({
                priority: "HIGH",
                type: "BUDGET_EXCEEDED",
                category: budget.category.name,
                monthlyLimit: budget.monthlyLimit,
                spent: budget.spent,
                exceededBy: money(spent.minus(limit)),
                recommendation:
                    "Review remaining discretionary spending in this category.",
            });
        } else if (budget.percentageUsed >= 80) {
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
            category.percentage >= 10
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

    let totalIncome = new Prisma.Decimal(0);
    let totalExpenses = new Prisma.Decimal(0);

    const months = result.months.map((item) => {
        const income = new Prisma.Decimal(item.income);
        const expenses = new Prisma.Decimal(item.expenses);
        const savings = income.minus(expenses);

        totalIncome = totalIncome.plus(income);
        totalExpenses = totalExpenses.plus(expenses);

        return {
            ...item,
            netSavings: money(savings),
            savingsRate: income.isZero()
                ? null
                : Number(
                    savings.div(income).mul(100).toFixed(2)
                ),
        };
    });

    const totalSavings = totalIncome.minus(totalExpenses);

    const bestSavingsMonth = months.reduce(
        (best, current) =>
            new Prisma.Decimal(current.netSavings).greaterThan(
                new Prisma.Decimal(best.netSavings)
            )
                ? current
                : best
    );

    const firstSavings = new Prisma.Decimal(
        months[0].netSavings
    );

    const latestSavings = new Prisma.Decimal(
        months[months.length - 1].netSavings
    );

    return {
        currency: CURRENCY,
        totalIncome: money(totalIncome),
        totalExpenses: money(totalExpenses),
        totalSavings: money(totalSavings),
        averageMonthlySavings: money(
            totalSavings.div(months.length)
        ),
        overallSavingsRate: totalIncome.isZero()
            ? null
            : Number(
                totalSavings
                    .div(totalIncome)
                    .mul(100)
                    .toFixed(2)
            ),
        savingsDifference: money(
            latestSavings.minus(firstSavings)
        ),
        bestSavingsMonth,
        months,
    };
}

