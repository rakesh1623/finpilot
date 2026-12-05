import { test } from "node:test";
import assert from "node:assert/strict";
import { compareMoney, compareAbsoluteMoney, summarizeFinancialGroups } from "../src/utils/financial-summary.js";
import { percentage, subtractMoney, sumMoney, budgetMetrics, isAtLeastPercent } from "../src/utils/financial-math.js";

const group = (nature: string, type: "INCOME" | "EXPENSE", amount: string | null, count = 1) => ({
    nature, type, _sum: { amount }, _count: { _all: count },
});
const groups = [
    group("REGULAR", "INCOME", "50000.30", 2),
    group("REGULAR", "EXPENSE", "1500.00", 3),
    group("INVESTMENT", "EXPENSE", "10000.00"),
    group("TRANSFER", "INCOME", "1000.00"),
    group("TRANSFER", "EXPENSE", "2000.00"),
    group("DEBT_REPAYMENT", "EXPENSE", "5000.00"),
    group("CASH_WITHDRAWAL", "EXPENSE", "500.00"),
    group("REFUND", "INCOME", "100.25"),
    group("LOAN_PROCEEDS", "INCOME", "20000.00"),
    group("UNKNOWN", "EXPENSE", "50.00"),
];
const summary = summarizeFinancialGroups(groups);

test("regular income excludes transfers, refunds and loans", () => assert.equal(summary.regularIncome, "50000.30"));
test("regular expenses exclude nonregular spending", () => assert.equal(summary.regularExpenses, "1500.00"));
test("all-nature inflow", () => assert.equal(summary.inflow, "71100.55"));
test("all-nature outflow", () => assert.equal(summary.outflow, "19050.00"));
test("net cash flow", () => assert.equal(summary.netCashFlow, "52050.55"));
test("ordinary surplus and rate", () => {
    const surplus = subtractMoney(summary.regularIncome, summary.regularExpenses);
    assert.equal(surplus, "48500.30");
    assert.equal(percentage(surplus, summary.regularIncome), 97);
});
test("breakdown preserves direction, nature, amount and count", () => assert.deepEqual(summary.breakdown[0], {
    nature: "REGULAR", type: "INCOME", amount: "50000.30", transactionCount: 2,
}));
test("count sums group counts, not group length", () => assert.equal(summary.transactionCount, 13));
test("breakdown inflow and outflow reconcile", () => {
    assert.equal(sumMoney(summary.breakdown.filter(x => x.type === "INCOME").map(x => x.amount)), summary.inflow);
    assert.equal(sumMoney(summary.breakdown.filter(x => x.type === "EXPENSE").map(x => x.amount)), summary.outflow);
});
test("empty summary", () => assert.deepEqual(summarizeFinancialGroups([]), {
    inflow: "0.00", outflow: "0.00", netCashFlow: "0.00", regularIncome: "0.00", regularExpenses: "0.00", transactionCount: 0, breakdown: [],
}));
test("null aggregate maps to zero", () => assert.equal(summarizeFinancialGroups([group("REGULAR", "INCOME", null, 0)]).inflow, "0.00"));
test("negative cash flow", () => assert.equal(summarizeFinancialGroups([group("REGULAR", "EXPENSE", "0.01")]).netCashFlow, "-0.01"));
test("Decimal-compatible aggregate", () => assert.equal(summarizeFinancialGroups([{
    nature: "REGULAR", type: "INCOME", _sum: { amount: { toFixed: () => "0.10" } }, _count: { _all: 1 },
}]).inflow, "0.10"));
test("large exact monetary comparison", () => assert.equal(compareMoney("9007199254740993.01", "9007199254740993.00"), 1));
test("negative comparison", () => assert.equal(compareMoney("-0.01", "0"), -1));
test("equal amounts compare equal", () => assert.equal(compareMoney("1", "1.00"), 0));
test("absolute difference sorting", () => assert.deepEqual(["0.01", "-2.00", "1.00"].sort((a, b) => compareAbsoluteMoney(b, a)), ["-2.00", "1.00", "0.01"]));
test("food budget fixture", () => assert.deepEqual(budgetMetrics("1499.30", "2000.00"), { spent: "1499.30", remaining: "500.70", percentageUsed: 74.97, status: "ON_TRACK" }));
test("rounded 10% must not trigger missing budget recommendation", () => {
    assert.equal(percentage("99.99", "1000"), 10);
    assert.equal(isAtLeastPercent("99.99", "1000", 10), false);
});
