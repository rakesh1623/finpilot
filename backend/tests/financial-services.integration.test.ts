import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Prisma } from "../generated/prisma/index.js";

// Opt-in only. Point DATABASE_URL at a disposable migrated test database.
test("financial services against PostgreSQL", {
    skip: process.env.FINPILOT_RUN_DB_TESTS !== "1",
    timeout: 900_000,
}, async t => {
    // Fail before importing Prisma, even when invoked outside the security gate.
    assert.equal(process.env.NODE_ENV, "test", "Set NODE_ENV=test");
    const url = process.env.DATABASE_URL;
    assert.ok(url && url === process.env.FINPILOT_TEST_DATABASE_URL,
        "Both URLs must point to the disposable test database");
    assert.ok(["postgresql:", "postgres:"].includes(new URL(url).protocol), "PostgreSQL required");
    const { prisma } = await import("../src/lib/prisma.js");
    const { getOverview, getCategoryBreakdown, getMonthlyTrends, getBudgetAnalytics } = await import("../src/modules/analytics/analytics.service.js");
    const { createBudget, getBudgetById } = await import("../src/modules/budgets/budget.service.js");
    const { getBudgetRecommendations, getSpendingTrends, getSavingsAnalysis, getTopExpenses, searchFinancialTransactions, compareMonthlySpending } = await import("../src/modules/ai/financial-tools.service.js");
    const { toPaise, formatPaise } = await import("../src/modules/imports/reconciliation/balance-reconciliation.js");
    const userIds: string[] = [];
    const period = { month: 11, year: 2026 };
    const december = { month: 12, year: 2026 };
    const january = { month: 1, year: 2027 };
    const date = new Date("2026-11-15T00:00:00.000Z");
    try {
        const createUser = async () => {
            const user = await prisma.user.create({
                data: {
                    name: "FinPilot isolated financial test", email: `financial-test-${randomUUID()}@example.invalid`,
                    passwordHash: "not-a-valid-password-hash",
                }
            });
            userIds.push(user.id);
            return user.id;
        };
        const userId = await createUser();
        const otherId = await createUser();
        const category = (name: string) => prisma.category.create({ data: { userId, name, type: "EXPENSE" } });
        const food = await category("Fixture food");
        const transport = await category("Fixture transport");
        const make = (amount: string, type: "INCOME" | "EXPENSE", nature: NonNullable<Prisma.TransactionCreateManyInput["nature"]> = "REGULAR", categoryId: string | null = null, extra: Partial<Prisma.TransactionCreateManyInput> = {}): Prisma.TransactionCreateManyInput => ({
            userId, amount, type, nature, categoryId, currency: "INR", transactionDate: date, description: "math-fixture", ...extra,
        });
        await prisma.transaction.createMany({
            data: [
                make("50000.10", "INCOME"), make("0.20", "INCOME"),
                make("1200.10", "EXPENSE", "REGULAR", food.id), make("299.20", "EXPENSE", "REGULAR", food.id),
                make("0.70", "EXPENSE", "REGULAR", transport.id),
                make("10000.00", "EXPENSE", "INVESTMENT", food.id), make("2000.00", "EXPENSE", "TRANSFER"),
                make("5000.00", "EXPENSE", "DEBT_REPAYMENT"), make("500.00", "EXPENSE", "CASH_WITHDRAWAL"),
                make("50.00", "EXPENSE", "UNKNOWN"), make("100.25", "INCOME", "REFUND"),
                make("20000.00", "INCOME", "LOAN_PROCEEDS"), make("1000.00", "INCOME", "TRANSFER"),
                make("9999.99", "INCOME", "REGULAR", null, { userId: otherId }),
                make("9999.99", "EXPENSE", "REGULAR", food.id, { currency: "USD" }),
                make("0.01", "EXPENSE", "REGULAR", food.id, { transactionDate: new Date("2026-10-31T23:59:59.999Z") }),
            ]
        });
        const budget = await createBudget(userId, { categoryId: food.id, monthlyLimit: "2000.00", ...period });
        await t.test("ordinary totals and all-nature cash flow share the same period and user", async () => {
            const result = await getOverview(userId, period);
            assert.equal(result.income, "50000.30"); assert.equal(result.expenses, "1500.00");
            assert.equal(result.netSavings, "48500.30"); assert.equal(result.savingsRate, 97);
            assert.equal(result.cashFlow.inflow, "71100.55"); assert.equal(result.cashFlow.outflow, "19050.00");
            assert.equal(result.cashFlow.netCashFlow, "52050.55");
            assert.equal(result.cashFlow.breakdown.reduce((n, x) => n + x.transactionCount, 0), 13);
        });
        await t.test("category totals exclude nonregular and non-INR amounts", async () => {
            const result = await getCategoryBreakdown(userId, period);
            assert.equal(result.totalExpenses, "1500.00");
            assert.equal(result.categories[0].categoryId, food.id);
            assert.equal(result.categories[0].amount, "1499.30");
            assert.equal(result.categories[1].amount, "0.70");
        });
        await t.test("budget creation and both budget read paths agree", async () => {
            const direct = await getBudgetById(userId, budget.id);
            const dashboard = (await getBudgetAnalytics(userId, period)).budgets.find(x => x.id === budget.id)!;
            for (const row of [budget, direct, dashboard]) {
                assert.equal(row.spent, "1499.30"); assert.equal(row.remaining, "500.70");
                assert.equal(row.percentageUsed, 74.97); assert.equal(row.status, "ON_TRACK");
            }
        });
        await t.test("monthly trends include exact UTC boundary and zero-fill", async () => {
            const result = await getMonthlyTrends(userId, { ...period, months: 3 });
            assert.deepEqual(result.months.map(x => x.expenses), ["0.00", "0.01", "1500.00"]);
        });
        await t.test("AI search aggregates all matches, not just returned rows", async () => {
            const result = await searchFinancialTransactions(userId, { search: "math-fixture", type: null, ...period, limit: 1 });
            assert.equal(result.totalMatches, 13); assert.equal(result.returnedCount, 1); assert.equal(result.hasMore, true);
            assert.equal(result.totalInflow, "71100.55"); assert.equal(result.totalOutflow, "19050.00");
            assert.equal(result.regularIncome, "50000.30"); assert.equal(result.regularExpenses, "1500.00");
            assert.equal(result.netCashFlow, "52050.55");
        });
        await t.test("AI nature search preserves nonregular semantics", async () => {
            const result = await searchFinancialTransactions(userId, { search: "investments", type: null, ...period, limit: 10 });
            assert.equal(result.totalOutflow, "10000.00"); assert.equal(result.regularExpenses, "0.00");
        });
        await t.test("AI top expenses excludes investment and USD", async () => {
            const result = await getTopExpenses(userId, { ...period, limit: 2 });
            assert.equal(result.totalOfReturnedExpenses, "1499.30");
        });
        await t.test("AI average and savings round only final result", async () => {
            const trend = await getSpendingTrends(userId, { ...period, months: 2 });
            assert.equal(trend.totalExpenses, "1500.01"); assert.equal(trend.averageMonthlyExpenses, "750.01");
            const savings = await getSavingsAnalysis(userId, { ...period, months: 2 });
            assert.equal(savings.totalSavings, "48500.29"); assert.equal(savings.averageMonthlySavings, "24250.15");
            assert.equal(savings.months[0].savingsRate, null);
        });
        await t.test("AI monthly comparison preserves exact difference", async () => {
            const result = await compareMonthlySpending(userId, { baseMonth: 10, baseYear: 2026, targetMonth: 11, targetYear: 2026 });
            assert.equal(result.difference, "1499.99"); assert.equal(result.direction, "INCREASED");
        });
        await t.test("empty dashboard preserves numeric zero rate", async () => {
            const result = await getOverview(userId, { month: 9, year: 2026 });
            assert.equal(result.income, "0.00"); assert.equal(result.expenses, "0.00"); assert.equal(result.savingsRate, 0);
        });
        const boundaries = [
            ["799.99", "ON_TRACK", 80, "200.01"], ["800.00", "WARNING", 80, "200.00"],
            ["1000.00", "WARNING", 100, "0.00"], ["1000.01", "EXCEEDED", 100, "-0.01"],
        ] as const;
        const ids: string[] = [];
        for (const [amount] of boundaries) {
            const c = await category(`Boundary ${amount}`);
            await prisma.transaction.create({ data: make(amount, "EXPENSE", "REGULAR", c.id, { transactionDate: new Date("2026-12-01T00:00:00.000Z") }) });
            ids.push((await createBudget(userId, { categoryId: c.id, monthlyLimit: "1000.00", ...december })).id);
        }
        await t.test("exact 80% and 100% budget thresholds across both services", async () => {
            const dashboard = await getBudgetAnalytics(userId, december);
            for (let i = 0; i < boundaries.length; i++) {
                const [, status, percentageUsed, remaining] = boundaries[i];
                const direct = await getBudgetById(userId, ids[i]);
                const analytics = dashboard.budgets.find(x => x.id === ids[i])!;
                for (const row of [direct, analytics]) {
                    assert.equal(row.status, status); assert.equal(row.percentageUsed, percentageUsed); assert.equal(row.remaining, remaining);
                }
            }
        });
        await t.test("AI budget warning follows exact status", async () => {
            const result = await getBudgetRecommendations(userId, december);
            assert.equal(result.recommendations.some(x => x.category === "Boundary 799.99"), false);
            assert.equal(result.recommendations.filter(x => x.type === "BUDGET_WARNING").length, 2);
            assert.equal(result.recommendations.filter(x => x.type === "BUDGET_EXCEEDED").length, 1);
        });
        const small = await category("Below ten percent");
        const large = await category("Above ten percent");
        await prisma.transaction.createMany({
            data: [
                make("99.99", "EXPENSE", "REGULAR", small.id, { transactionDate: new Date("2027-01-01T00:00:00.000Z") }),
                make("900.01", "EXPENSE", "REGULAR", large.id, { transactionDate: new Date("2027-01-01T00:00:00.000Z") }),
            ]
        });
        await t.test("AI missing-budget threshold uses exact ratio", async () => {
            const result = await getBudgetRecommendations(userId, january);
            assert.equal(result.recommendations.some(x => x.category === small.name), false);
            assert.equal(result.recommendations.some(x => x.category === large.name), true);
        });
        await t.test("reconciliation wrapper preserves signed paise", () => {
            assert.equal(toPaise("0.01"), 1n); assert.equal(toPaise("-0.01"), -1n);
            assert.equal(formatPaise(-1n), "-0.01");
        });
    } finally {
        try {
            // Only IDs created by this invocation; dependent records cascade.
            if (userIds.length) await prisma.user.deleteMany({ where: { id: { in: userIds } } });
        } finally {
            await prisma.$disconnect();
        }
    }
});
