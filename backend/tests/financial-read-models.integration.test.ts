import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Prisma } from "../generated/prisma/index.js";

const json = (value: unknown) => JSON.parse(JSON.stringify(value));

test("consolidated financial reads preserve PostgreSQL contracts", {
    skip: process.env.FINPILOT_RUN_DB_TESTS !== "1",
}, async t => {
    assert.equal(process.env.NODE_ENV, "test");
    const url = process.env.DATABASE_URL;
    assert.ok(url && url === process.env.FINPILOT_TEST_DATABASE_URL, "Use a disposable database");
    assert.ok(["postgres:", "postgresql:"].includes(new URL(url).protocol));
    const { prisma } = await import("../src/lib/prisma.js");
    const { getTransactions } = await import("../src/modules/transactions/transaction.service.js");
    const { getCategoryBreakdown, getBudgetAnalytics, getMonthlyTrends, getRecentTransactions } = await import("../src/modules/analytics/analytics.service.js");
    const { searchFinancialTransactions } = await import("../src/modules/ai/financial-tools.service.js");
    const { summarizeFinancialGroups } = await import("../src/utils/financial-summary.js");
    const { money } = await import("../src/utils/financial-math.js");
    const users: string[] = [];
    const globals: string[] = [];
    const period = { month: 11, year: 2026 };
    const start = new Date("2026-11-01T00:00:00.000Z");
    const end = new Date("2026-12-01T00:00:00.000Z");
    const date = new Date("2026-11-15T12:34:56.789Z");
    const marker = `read-${randomUUID()}`;
    try {
        async function user() {
            const row = await prisma.user.create({ data: { name: "Synthetic read test", email: `${randomUUID()}@example.invalid`, passwordHash: "invalid-fixture" } });
            users.push(row.id); return row.id;
        }
        const a = await user(), b = await user(), empty = await user();
        const own = await prisma.category.create({ data: { userId: a, name: `${marker}-food`, type: "EXPENSE" } });
        const other = await prisma.category.create({ data: { userId: b, name: `${marker}-private`, type: "EXPENSE" } });
        const global = await prisma.category.create({ data: { name: `${marker}-global`, type: "EXPENSE" } });
        globals.push(global.id);
        const make = (amount: string, extra: Partial<Prisma.TransactionCreateManyInput> = {}): Prisma.TransactionCreateManyInput => ({
            id: randomUUID(), userId: a, amount, type: "EXPENSE", currency: "INR", nature: "REGULAR", description: `${marker} Cafe`, merchant: "Fixture Cafe", transactionDate: date, createdAt: date, ...extra,
        });
        await prisma.transaction.createMany({ data: [
            make("0.10", { categoryId: own.id, sourceMetadata: { note: "synthetic", count: 2 } }),
            make("0.20", { categoryId: own.id }),
            make("999999999999.99", { categoryId: global.id, description: `${marker} Large`, merchant: null }),
            make("0.30", { categoryId: null, transactionDate: start }),
            make("2.00", { categoryId: own.id, currency: "USD" }),
            make("3.00", { categoryId: own.id, nature: "TRANSFER" }),
            make("4.00", { type: "INCOME", categoryId: null }),
            make("5.00", { transactionDate: new Date(start.getTime() - 1) }),
            make("6.00", { transactionDate: end }),
            make("100.00", { userId: b, categoryId: other.id }),
        ] });
        await prisma.budget.createMany({ data: [
            { userId: a, categoryId: own.id, monthlyLimit: "1.00", ...period },
            { userId: a, categoryId: global.id, monthlyLimit: "999999999999.99", ...period },
            { userId: b, categoryId: other.id, monthlyLimit: "100.00", ...period },
        ] });
        const page = { page: 1, limit: 3, sort: "newest" as const };
        const search = { search: marker, type: null, month: null, year: null, limit: 2 };
        await t.test("list projection matches Prisma including Decimal, dates and JSON", async () => {
            const expected = await prisma.transaction.findMany({ where: { userId: a }, include: { category: true }, orderBy: [{ transactionDate: "desc" }, { id: "desc" }], take: 100 });
            const actual = await getTransactions(a, { ...page, limit: 100 });
            assert.deepEqual(json(actual.transactions), json(expected));
            assert.equal(actual.pagination.total, 9);
            assert.ok(actual.transactions[0].transactionDate instanceof Date);
            assert.equal(typeof actual.transactions[0].amount.toFixed, "function");
        });
        await t.test("stable ties and ascending/descending pages", async () => {
            const expected = await prisma.transaction.findMany({ where: { userId: a }, orderBy: [{ transactionDate: "desc" }, { id: "desc" }], select: { id: true } });
            const ids: string[] = [];
            for (let p = 1; p <= 3; p++) ids.push(...(await getTransactions(a, { ...page, page: p })).transactions.map(r => r.id));
            assert.deepEqual(ids, expected.map(r => r.id));
            const oldest = await getTransactions(a, { ...page, sort: "oldest", limit: 100 });
            assert.deepEqual(oldest.transactions.map(r => r.id), [...ids].reverse());
        });
        await t.test("empty and out-of-range pages retain exact totals", async () => {
            const beyond = await getTransactions(a, { ...page, page: 999 });
            assert.deepEqual(beyond.transactions, []); assert.equal(beyond.pagination.total, 9); assert.equal(beyond.pagination.totalPages, 3);
            const none = await getTransactions(empty, page);
            assert.deepEqual(none.transactions, []); assert.equal(none.pagination.total, 0); assert.equal(none.pagination.totalPages, 0);
        });
        await t.test("combined filters and inclusive date bounds match Prisma", async () => {
            const expected = await prisma.transaction.findMany({ where: { userId: a, type: "EXPENSE", categoryId: own.id, transactionDate: { gte: date, lte: date }, OR: [{ description: { contains: "CAFE", mode: "insensitive" } }, { merchant: { contains: "CAFE", mode: "insensitive" } }] }, include: { category: true }, orderBy: [{ transactionDate: "desc" }, { id: "desc" }] });
            const actual = await getTransactions(a, { ...page, limit: 100, type: "EXPENSE", categoryId: own.id, from: date, to: date, search: "CAFE" });
            assert.deepEqual(json(actual.transactions), json(expected)); assert.equal(actual.pagination.total, expected.length);
        });
        await t.test("search metacharacters retain Prisma semantics; SQL-like text is bound", async () => {
            for (const term of ["Ca_e", "%", "' OR 1=1 --", "\\"]) {
                const expected = await prisma.transaction.count({ where: { userId: a, OR: [{ description: { contains: term, mode: "insensitive" } }, { merchant: { contains: term, mode: "insensitive" } }] } });
                assert.equal((await getTransactions(a, { ...page, search: term })).pagination.total, expected);
            }
            assert.equal((await searchFinancialTransactions(a, { ...search, search: "' OR 1=1 --" })).totalMatches, 0);
        });
        await t.test("category totals retain exact decimal and ordinary INR scope", async () => {
            const result = await getCategoryBreakdown(a, period);
            assert.equal(result.totalExpenses, "1000000000000.59");
            assert.equal(result.categories.find(r => r.categoryId === own.id)?.amount, "0.30");
            assert.equal(result.categories.find(r => r.categoryId === null)?.categoryName, "Uncategorized");
            assert.equal(result.categories.find(r => r.categoryId === global.id)?.categoryName, global.name);
            assert.deepEqual((await getCategoryBreakdown(empty, period)).categories, []);
        });
        await t.test("UTC monthly boundaries, zero fill and exact sums", async () => {
            const result = await getMonthlyTrends(a, { ...period, months: 3 });
            assert.deepEqual(result.months.map(r => [r.month, r.income, r.expenses]), [[9,"0.00","0.00"],[10,"0.00","5.00"],[11,"4.00","1000000000000.59"]]);
        });
        await t.test("budget joins retain exact status, scope and zero-spend budgets", async () => {
            const noSpend = await prisma.category.create({ data: { userId: a, name: `${marker}-zero`, type: "EXPENSE" } });
            await prisma.budget.create({ data: { userId: a, categoryId: noSpend.id, monthlyLimit: "100.00", ...period } });
            const result = await getBudgetAnalytics(a, period);
            assert.equal(result.budgets.length, 3);
            assert.equal(result.budgets.find(r => r.category.id === own.id)?.spent, "0.30");
            assert.equal(result.budgets.find(r => r.category.id === global.id)?.status, "WARNING");
            assert.equal(result.budgets.find(r => r.category.id === noSpend.id)?.spent, "0.00");
            assert.deepEqual((await getBudgetAnalytics(empty, period)).budgets, []);
        });
        await t.test("recent projection matches Prisma and retains all currencies", async () => {
            const expected = await prisma.transaction.findMany({ where: { userId: a }, orderBy: [{ transactionDate: "desc" }, { createdAt: "desc" }, { id: "desc" }], include: { category: { select: { id: true, name: true } } }, take: 100 });
            assert.deepEqual(json(await getRecentTransactions(a, 100)), json(expected));
        });
        await t.test("AI search page and exact full totals match Prisma, including aliases", async () => {
            const where = { userId: a, currency: "INR" };
            const grouped = await prisma.transaction.groupBy({ by: ["type", "nature"], where, _sum: { amount: true }, _count: { _all: true } });
            const expected = summarizeFinancialGroups(grouped);
            const result = await searchFinancialTransactions(a, search);
            assert.equal(result.totalMatches, expected.transactionCount); assert.equal(result.totalOutflow, expected.outflow); assert.equal(result.totalInflow, expected.inflow); assert.equal(result.regularExpenses, expected.regularExpenses);
            assert.equal(result.returnedCount, 2); assert.equal(result.hasMore, true);
            const details = await prisma.transaction.findMany({ where, orderBy: [{ transactionDate: "desc" }, { id: "desc" }], take: 2, select: { id: true, amount: true, description: true, merchant: true, type: true, nature: true, paymentMethod: true, transactionDate: true, category: { select: { name: true } } } });
            assert.deepEqual(json(result.transactions), json(details.map(r => ({ ...r, amount: money(r.amount) }))));
            assert.equal((await searchFinancialTransactions(a, { ...search, search: "transfers" })).totalOutflow, "3.00");
            assert.equal((await searchFinancialTransactions(a, { ...search, search: own.name, type: "EXPENSE", ...period })).totalMatches, 3);
            const none = await searchFinancialTransactions(empty, search); assert.equal(none.totalMatches, 0); assert.deepEqual(none.transactions, []); assert.deepEqual(none.natureBreakdown, []);
        });
        await t.test("foreign category metadata is not disclosed even with corrupted legacy links", async () => {
            const corrupted = await prisma.transaction.create({ data: make("1.00", { categoryId: other.id, description: "corrupted fixture", merchant: null }) });
            const badBudget = await prisma.budget.create({ data: { userId: a, categoryId: other.id, monthlyLimit: "10.00", ...period } });
            assert.ok(!(await getBudgetAnalytics(a, period)).budgets.some(r => r.id === badBudget.id));
            const list = await getTransactions(a, { ...page, search: "corrupted fixture" });
            assert.equal(list.transactions[0].id, corrupted.id); assert.equal(list.transactions[0].category, null);
            const recent = await getRecentTransactions(a, 100); assert.equal(recent.find(r => r.id === corrupted.id)?.category, null);
            const categories = await getCategoryBreakdown(a, period); assert.equal(categories.categories.find(r => r.categoryId === other.id)?.categoryName, "Unknown");
            const ai = await searchFinancialTransactions(a, { ...search, search: "corrupted fixture" }); assert.equal(ai.transactions[0].category, null);
            assert.equal((await searchFinancialTransactions(a, { ...search, search: other.name })).totalMatches, 0);
        });
    } finally {
        try {
            if (users.length) await prisma.user.deleteMany({ where: { id: { in: users } } });
            if (globals.length) await prisma.category.deleteMany({ where: { id: { in: globals } } });
        } finally { await prisma.$disconnect(); }
    }
});
