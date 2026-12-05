import assert from "node:assert/strict";
import { test } from "node:test";
import { getStatementConfirmationPolicy } from "../src/modules/imports/source/reconciliation-policy.js";

const passed = {
    status: "PASSED",
    transactionCount: 2,
    summaryVerified: true,
    balanceMismatchCount: 0,
    errors: [],
};
const partial = { ...passed, status: "PARTIAL", summaryVerified: false };
const cases: Array<[string, unknown, number, boolean]> = [
    ["valid PASSED", passed, 2, true],
    ["valid PARTIAL", partial, 2, true],
    ["PARTIAL with parser warning", { ...partial, errors: ["Summary unavailable"] }, 2, true],
    ["FAILED", { ...passed, status: "FAILED" }, 2, false],
    ["NOT_AVAILABLE", { ...passed, status: "NOT_AVAILABLE" }, 2, false],
    ["missing report", null, 2, false],
    ["invalid report", [], 2, false],
    ["unknown status", { ...passed, status: "UNKNOWN" }, 2, false],
    ["missing status", {}, 2, false],
    ["row count mismatch", passed, 3, false],
    ["invalid expected row count", passed, 0, false],
    ["missing summary flag", { ...passed, summaryVerified: undefined }, 2, false],
    ["invalid errors array", { ...passed, errors: [123] }, 2, false],
    ["PASSED but summary not verified", { ...passed, summaryVerified: false }, 2, false],
    ["PASSED with errors", { ...passed, errors: ["Mismatch"] }, 2, false],
    ["running balance mismatch", { ...partial, balanceMismatchCount: 1 }, 2, false],
    ["PARTIAL without checked mismatch count", { ...partial, balanceMismatchCount: undefined }, 2, false],
    ["PASSED with optional mismatch count absent", { ...passed, balanceMismatchCount: undefined }, 2, true],
];

for (const [name, report, count, allowed] of cases) {
    test(name, () => {
        const policy = getStatementConfirmationPolicy(report, count);
        assert.equal(policy.allowed, allowed);
        assert.equal(Boolean(policy.blockReason), !allowed);
    });
}

test("PARTIAL includes a warning; PASSED does not", () => {
    assert.ok(getStatementConfirmationPolicy(partial, 2).warning);
    assert.equal(getStatementConfirmationPolicy(passed, 2).warning, null);
});
