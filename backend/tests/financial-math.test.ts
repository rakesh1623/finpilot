import { test } from "node:test";
import assert from "node:assert/strict";
import { toPaise, formatPaise, money, sumMoney, subtractMoney, divideRounded, percentage, percentageChange, averageMoney, isAtLeastPercent, budgetMetrics } from "../src/utils/financial-math.js";

const parsing: [string, bigint][] = [
    ["0", 0n], ["0.01", 1n], ["0.1", 10n], ["365.00", 36500n],
    ["-100.50", -10050n], ["-0.00", 0n], ["999999999999.99", 99999999999999n],
    ["9007199254740993.01", 900719925474099301n],
];
for (const [input, expected] of parsing) test(`parse ${input}`, () => assert.equal(toPaise(input), expected));
for (const input of ["", "1.001", "1e3", "NaN", "Infinity", "1,000.00", " 1.00", "1.00\n", "1.", ".5"])
    test(`reject ${JSON.stringify(input)}`, () => assert.throws(() => toPaise(input), RangeError));

test("Decimal-compatible object", () => assert.equal(money({ toFixed: () => "1.2" }), "1.20"));
test("reject number at runtime", () => assert.throws(() => toPaise(0.1 as unknown as string)));
test("negative sub-rupee format", () => assert.equal(formatPaise(-1n), "-0.01"));
test("zero format", () => assert.equal(formatPaise(0n), "0.00"));
test("exact 0.1 + 0.2", () => assert.equal(sumMoney(["0.1", "0.2"]), "0.30"));
test("many small amounts", () => assert.equal(sumMoney(Array(10000).fill("0.01")), "100.00"));
test("empty sum", () => assert.equal(sumMoney([]), "0.00"));
test("large sum", () => assert.equal(sumMoney(["9007199254740993.01", "0.09"]), "9007199254740993.10"));
test("negative difference", () => assert.equal(subtractMoney("100", "100.01"), "-0.01"));
test("exact cancellation", () => assert.equal(sumMoney(["0.01", "-0.01"]), "0.00"));
test("positive half tie", () => assert.equal(divideRounded(5n, 2n), 3n));
test("negative half tie", () => assert.equal(divideRounded(-5n, 2n), -3n));
test("below half", () => assert.equal(divideRounded(4n, 3n), 1n));
test("invalid division", () => assert.throws(() => divideRounded(1n, 0n), RangeError));
test("one third percentage", () => assert.equal(percentage("1", "3"), 33.33));
test("two thirds percentage", () => assert.equal(percentage("2", "3"), 66.67));
test("percentage half tie", () => assert.equal(percentage("1", "32"), 3.13));
test("negative percentage half tie", () => assert.equal(percentage("-1", "32"), -3.13));
test("zero denominator", () => assert.equal(percentage("100", "0"), null));
test("zero numerator", () => assert.equal(percentage("0", "100"), 0));
test("negative denominator rejected", () => assert.throws(() => percentage("1", "-1"), RangeError));
test("unsafe numeric percentage rejected", () => assert.throws(() => percentage("900719925474099300", "0.01"), RangeError));
test("negative surplus rate", () => assert.equal(percentage("-500", "1000"), -50));
test("zero to zero change", () => assert.equal(percentageChange("0", "0"), 0));
test("zero to positive change", () => assert.equal(percentageChange("0", "1"), null));
test("positive to zero change", () => assert.equal(percentageChange("1", "0"), -100));
test("negative base change", () => assert.equal(percentageChange("-100", "-50"), 50));
test("average rounds once", () => assert.equal(averageMoney(["0.01", "0.02"]), "0.02"));
test("negative average tie", () => assert.equal(averageMoney(["-0.01", "-0.02"]), "-0.02"));
test("empty average", () => assert.equal(averageMoney([]), null));
test("exact threshold below rounded display", () => assert.equal(isAtLeastPercent("799.99", "1000", 80), false));
test("exact threshold equal", () => assert.equal(isAtLeastPercent("800", "1000", 80), true));
test("exact threshold invalid denominator", () => assert.throws(() => isAtLeastPercent("0", "0", 80), RangeError));
test("category 9.999% not 10%", () => assert.equal(isAtLeastPercent("99.99", "1000", 10), false));
for (const [spent, status, displayed, remaining] of [
    ["0", "ON_TRACK", 0, "1000.00"],
    ["799.99", "ON_TRACK", 80, "200.01"],
    ["800", "WARNING", 80, "200.00"],
    ["1000", "WARNING", 100, "0.00"],
    ["1000.01", "EXCEEDED", 100, "-0.01"],
    ["1500", "EXCEEDED", 150, "-500.00"],
] as const) test(`budget ${spent}`, () => assert.deepEqual(budgetMetrics(spent, "1000"), { spent: money(spent), remaining, percentageUsed: displayed, status }));
test("zero budget rejected", () => assert.throws(() => budgetMetrics("0", "0"), RangeError));
test("negative spending rejected", () => assert.throws(() => budgetMetrics("-1", "1000"), RangeError));
test("negative budget rejected", () => assert.throws(() => budgetMetrics("0", "-1"), RangeError));
