import assert from "node:assert/strict";
import { test } from "node:test";
import { checkFinalization, getStagedRowIssue, isReviewReady, summarizeReviewRows, type AccountingRow } from "../src/modules/imports/confirmation/row-consistency.js";

const saved = { description: "Reviewed", merchant: null, categoryId: null, nature: "TRANSFER", paymentMethod: "UPI" };
const reviewedAt = new Date("2026-01-01T00:00:00Z");
function row(n: number, changes: Partial<AccountingRow> = {}): AccountingRow {
    return { id: `r${n}`, rowNumber: n, status: "PENDING", transactionId: null, reviewStatus: "PENDING", duplicateMatch: "NONE", duplicateResolution: "UNRESOLVED", reviewVersion: 0, reviewedAt: null, reviewedData: null, ...changes };
}
const approved = (n: number, changes: Partial<AccountingRow> = {}) => row(n, { reviewStatus: "APPROVED", reviewVersion: 1, reviewedAt, reviewedData: saved, ...changes });
const excluded = (n: number, changes: Partial<AccountingRow> = {}) => approved(n, { reviewStatus: "EXCLUDED", ...changes });
const exact = (n: number) => row(n, { status: "DUPLICATE", duplicateMatch: "EXACT" });
const rejected = (n: number) => row(n, { status: "REJECTED", reviewStatus: "NOT_REQUIRED" });
const template = (n: number, changes: Partial<AccountingRow> = {}) => row(n, { reviewStatus: "NOT_REQUIRED", ...changes });
const before = [approved(1), excluded(2), exact(3), rejected(4), approved(5, { duplicateMatch: "POSSIBLE", duplicateResolution: "KEEP" })];
const after = [ { ...before[0], status: "IMPORTED", transactionId: "t1" }, { ...before[1], status: "EXCLUDED" }, before[2], before[3], { ...before[4], status: "DUPLICATE", duplicateMatch: "EXACT" } ];
const valid = { totalRows: 5, bank: true, before, after, importedLinks: new Map([["r1", "t1"]]), duplicateIds: ["r5"], ownedTransactionIds: new Set(["t1"]), insertedCount: 1 };
const replace = (rows: AccountingRow[], index: number, changes: Partial<AccountingRow>) => rows.map((r, i) => i === index ? { ...r, ...changes } : r);

test("mixed outcomes are fully accounted for", () => assert.deepEqual(checkFinalization(valid), { ok: true, counts: { importedRows: 1, excludedRows: 1, duplicateRows: 2, rejectedRows: 1 } }));
test("row order does not affect accounting", () => assert.ok(checkFinalization({ ...valid, after: [...after].reverse() }).ok));
for (const [name, input] of [
    ["missing source row", { before: before.slice(1) }],
    ["missing final row", { after: after.slice(1) }],
    ["duplicate final row ID", { after: replace(after, 1, { id: "r1" }) }],
    ["duplicate row number", { after: replace(after, 1, { rowNumber: 1 }) }],
    ["replaced row", { after: replace(after, 1, { id: "new" }) }],
    ["renumbered row", { after: replace(after, 1, { rowNumber: 99 }) }],
    ["pending final row", { after: replace(after, 0, { status: "PENDING" }) }],
    ["missing transaction link", { after: replace(after, 0, { transactionId: null }) }],
    ["wrong transaction link", { after: replace(after, 0, { transactionId: "t2" }) }],
    ["excluded row linked", { after: replace(after, 1, { transactionId: "t1" }) }],
    ["rejected row linked", { after: replace(after, 3, { transactionId: "t1" }) }],
    ["duplicate row linked", { after: replace(after, 2, { transactionId: "t1" }) }],
    ["missing owned transaction", { ownedTransactionIds: new Set<string>() }],
    ["unexpected owned transaction", { ownedTransactionIds: new Set(["t1", "t2"]) }],
    ["inserted count mismatch", { insertedCount: 2 }],
    ["negative inserted count", { insertedCount: -1 }],
    ["duplicate plan repeats row", { duplicateIds: ["r5", "r5"] }],
    ["duplicate plan includes excluded row", { duplicateIds: ["r5", "r2"] }],
    ["duplicate plan includes rejected row", { duplicateIds: ["r5", "r4"] }],
    ["duplicate plan includes initially duplicate row", { duplicateIds: ["r5", "r3"] }],
    ["duplicate plan includes unknown row", { duplicateIds: ["r5", "unknown"] }],
    ["approved row has no outcome", { duplicateIds: [] }],
    ["approved row has two outcomes", { duplicateIds: ["r5", "r1"] }],
    ["changed review decision", { after: replace(after, 0, { reviewStatus: "EXCLUDED" }) }],
    ["changed review version", { after: replace(after, 0, { reviewVersion: 2 }) }],
    ["changed duplicate resolution", { after: replace(after, 4, { duplicateResolution: "EXCLUDE" }) }],
    ["final bank duplicate not exact", { after: replace(after, 4, { duplicateMatch: "POSSIBLE" }) }],
    ["unreviewed source", { before: replace(before, 0, { reviewStatus: "PENDING", reviewedAt: null }) }],
    ["prelinked source", { before: replace(before, 0, { transactionId: "t1" }) }],
] as const) {
    test(`rejects ${name}`, () => assert.equal(checkFinalization({ ...valid, ...input }).ok, false));
}
test("two imported rows cannot share a transaction ID", () => {
    const rows = [approved(1), approved(2)];
    assert.equal(checkFinalization({ totalRows: 2, bank: true, before: rows, after: rows.map(r => ({ ...r, status: "IMPORTED", transactionId: "t1" })), importedLinks: new Map([["r1", "t1"], ["r2", "t1"]]), duplicateIds: [], ownedTransactionIds: new Set(["t1"]), insertedCount: 2 }).ok, false);
});
for (const [name, r] of [
    ["approved possible without KEEP", approved(1, { duplicateMatch: "POSSIBLE" })],
    ["excluded possible without EXCLUDE", excluded(1, { duplicateMatch: "POSSIBLE" })],
    ["nonduplicate with KEEP", approved(1, { duplicateResolution: "KEEP" })],
    ["pending possible with EXCLUDE", row(1, { duplicateMatch: "POSSIBLE", duplicateResolution: "EXCLUDE" })],
    ["approved without saved review", approved(1, { reviewedData: null })],
    ["approved without timestamp", approved(1, { reviewedAt: null })],
    ["approved with version zero", approved(1, { reviewVersion: 0 })],
    ["pending with decision timestamp", row(1, { reviewedAt })],
    ["edited pending without saved data", row(1, { reviewVersion: 1 })],
    ["exact duplicate with approval", { ...exact(1), reviewStatus: "APPROVED" }],
    ["rejected with review version", { ...rejected(1), reviewVersion: 1 }],
    ["bank pending marked NOT_REQUIRED", row(1, { reviewStatus: "NOT_REQUIRED" })],
] as const) test(`staged validation rejects ${name}`, () => assert.ok(getStagedRowIssue(1, [r], true)));

test("pending SAVE and RESET snapshots are valid", () => assert.equal(getStagedRowIssue(1, [row(1, { reviewVersion: 2, reviewedData: saved })], true), null));
test("pending possible KEEP is valid but not ready", () => { const rows = [row(1, { duplicateMatch: "POSSIBLE", duplicateResolution: "KEEP", reviewVersion: 1, reviewedData: saved })]; assert.equal(getStagedRowIssue(1, rows, true), null); assert.equal(isReviewReady(1, "REVIEW", rows, true), false); });
test("all exact duplicates are ready to finalize", () => assert.equal(isReviewReady(2, "REVIEW", [exact(1), exact(2)], true), true));
test("all excluded rows are ready to finalize", () => assert.equal(isReviewReady(1, "REVIEW", [excluded(1)], true), true));
test("all exact duplicates finalize with zero inserts", () => { const rows = [exact(1), exact(2)]; assert.deepEqual(checkFinalization({ totalRows: 2, bank: true, before: rows, after: rows, importedLinks: new Map(), duplicateIds: [], ownedTransactionIds: new Set(), insertedCount: 0 }), { ok: true, counts: { importedRows: 0, excludedRows: 0, duplicateRows: 2, rejectedRows: 0 } }); });
test("all excluded finalize with zero inserts", () => { const rows = [excluded(1)]; assert.ok(checkFinalization({ totalRows: 1, bank: true, before: rows, after: [{ ...rows[0], status: "EXCLUDED" }], importedLinks: new Map(), duplicateIds: [], ownedTransactionIds: new Set(), insertedCount: 0 }).ok); });
test("blocked policy prevents readiness", () => assert.equal(isReviewReady(1, "REVIEW", [approved(1)], false), false));
test("completed batch never ready", () => assert.equal(isReviewReady(1, "COMPLETED", [exact(1)], true), false));
test("empty batch never ready", () => assert.equal(isReviewReady(0, "REVIEW", [], true), false));
test("count mismatch prevents readiness", () => assert.equal(isReviewReady(2, "REVIEW", [approved(1)], true), false));
test("invalid approved duplicate prevents readiness", () => assert.equal(isReviewReady(1, "REVIEW", [approved(1, { duplicateMatch: "POSSIBLE" })], true), false));
test("summary does not double count skipped rows", () => { const s = summarizeReviewRows([...before, row(6, { duplicateMatch: "POSSIBLE" })]); assert.equal(s.totalRows, 6); assert.equal(s.pending, 1); assert.equal(s.approved, 2); assert.equal(s.excluded, 1); assert.equal(s.exactDuplicates, 1); assert.equal(s.rejected, 1); assert.equal(s.unresolvedDuplicates, 1); assert.equal(s.progressPercentage, 75); });
test("completed summary counts terminal outcomes", () => { const s = summarizeReviewRows(after); assert.equal(s.imported, 1); assert.equal(s.excluded, 1); assert.equal(s.exactDuplicates, 2); assert.equal(s.rejected, 1); assert.equal(s.pending, 0); assert.equal(s.progressPercentage, 100); });
test("template import uses same final accounting", () => { const rows = [template(1), template(2), template(3, { status: "DUPLICATE", duplicateMatch: "NONE" }), rejected(4)]; assert.deepEqual(checkFinalization({ totalRows: 4, bank: false, before: rows, after: [{ ...rows[0], status: "IMPORTED", transactionId: "t1" }, { ...rows[1], status: "DUPLICATE" }, rows[2], rows[3]], importedLinks: new Map([["r1", "t1"]]), duplicateIds: ["r2"], ownedTransactionIds: new Set(["t1"]), insertedCount: 1 }), { ok: true, counts: { importedRows: 1, excludedRows: 0, duplicateRows: 2, rejectedRows: 1 } }); });
test("template with unexpected review is blocked", () => assert.ok(getStagedRowIssue(1, [approved(1)], false)));
