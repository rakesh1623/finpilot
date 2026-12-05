import assert from "node:assert/strict";
import { test } from "node:test";
import {
    createStatementSeal, verifyStatementSeal, getSourceRowIssue, isIntegritySecret,
    type StatementIntegrityBatch, type StatementIntegrityRow,
} from "../src/modules/imports/source/source-integrity.js";

// Synthetic fixtures only. Never use the fixture key in a deployed environment.
const secret = "ab".repeat(32);
const strong = "cd".repeat(32);
const batch: StatementIntegrityBatch = {
    id: "batch-1", userId: "user-1", totalRows: 3,
    sourceFormat: "BANK_STATEMENT", documentType: "PDF", sourceBank: "HDFC",
    sourceAccountId: "account-1", sourceAccountLast4: "1234", fileHash: "file-hash",
    reconciliation: { status: "PASSED", transactionCount: 3, summaryVerified: true, errors: [] },
};
const raw = { date: "2026-01-01", amount: "25.5", type: "EXPENSE", currency: "INR",
    description: "UPI SHOP", sourceDescription: "UPI SHOP ORIGINAL", reference: "123456",
    balance: "100.00", sourceBank: "HDFC", sourcePage: "1" };
const normalized = { date: raw.date, amount: "25.50", type: raw.type, currency: raw.currency,
    description: raw.description, merchant: null, category: null, categoryId: null };
const metadata = { originalNarration: raw.sourceDescription, reference: raw.reference,
    originalDate: raw.date, originalAmount: "25.50", originalType: raw.type, currency: raw.currency,
    balance: raw.balance, sourcePage: "1", sourceEndPage: "" };
const row: StatementIntegrityRow = { rowNumber: 1, rawData: raw, normalizedData: normalized,
    fingerprint: "legacy-1", status: "PENDING", sourceFingerprint: strong,
    sourceMetadata: metadata, suggestedNature: "REGULAR", duplicateMatch: "NONE" };
const weak: StatementIntegrityRow = { ...row, rowNumber: 2, fingerprint: "legacy-2",
    rawData: { ...raw, reference: "0000" }, sourceMetadata: { ...metadata, reference: "0000" },
    sourceFingerprint: null, duplicateMatch: "POSSIBLE" };
const rejected: StatementIntegrityRow = { rowNumber: 3, rawData: { amount: "invalid" },
    normalizedData: {}, fingerprint: "invalid:fixture", status: "REJECTED" };
const rows = [row, weak, rejected];
const signed = { ...batch, sourceIntegritySeal: createStatementSeal(batch, rows, secret) };
// This stub isolates cross-check behavior. The actual fingerprint algorithm is tested
// separately in statement-integrity-contract.test.ts using the repository dependencies.
const fingerprintFor = (_account: string | null, data: Record<string, string>) =>
    data.reference === "123456" ? strong : null;

test("valid statement seal", () => assert.ok(verifyStatementSeal(signed, rows, secret)));
test("row ordering does not affect seal", () => assert.ok(verifyStatementSeal(signed, [...rows].reverse(), secret)));
test("JSON key ordering does not affect seal", () => {
    const reordered = { ...row, rawData: Object.fromEntries(Object.entries(raw).reverse()) };
    assert.ok(verifyStatementSeal(signed, [reordered, weak, rejected], secret));
});
test("database null/default fields match prepared optional fields", () => {
    const persisted = { ...rejected, sourceFingerprint: null, sourceMetadata: null, suggestedNature: null, duplicateMatch: "NONE" };
    assert.ok(verifyStatementSeal(signed, [row, weak, persisted], secret));
});
test("editable review fields do not change seal", () => {
    const edited = { ...row, reviewedData: { merchant: "New", nature: "TRANSFER" }, reviewStatus: "APPROVED", reviewVersion: 3, duplicateResolution: "KEEP" };
    assert.ok(verifyStatementSeal(signed, [edited, weak, rejected], secret));
});
const rowChanges: Array<[string, StatementIntegrityRow]> = [
    ["raw amount", { ...row, rawData: { ...raw, amount: "26.00" } }],
    ["normalized amount", { ...row, normalizedData: { ...normalized, amount: "26.00" } }],
    ["date", { ...row, normalizedData: { ...normalized, date: "2026-01-02" } }],
    ["direction", { ...row, normalizedData: { ...normalized, type: "INCOME" } }],
    ["currency", { ...row, normalizedData: { ...normalized, currency: "USD" } }],
    ["bank reference", { ...row, rawData: { ...raw, reference: "123457" } }],
    ["running balance", { ...row, rawData: { ...raw, balance: "99.00" } }],
    ["narration", { ...row, sourceMetadata: { ...metadata, originalNarration: "modified" } }],
    ["source fingerprint", { ...row, sourceFingerprint: null }],
    ["legacy fingerprint", { ...row, fingerprint: "changed" }],
    ["initial duplicate match", { ...row, duplicateMatch: "POSSIBLE" }],
    ["initial status", { ...row, status: "REJECTED" }],
    ["row number", { ...row, rowNumber: 4 }],
    ["coordinated changes", { ...row, rawData: { ...raw, amount: "26.00" }, normalizedData: { ...normalized, amount: "26.00" }, sourceMetadata: { ...metadata, originalAmount: "26.00" } }],
];
for (const [name, changed] of rowChanges) test(`seal detects ${name} change`, () => assert.equal(verifyStatementSeal(signed, [changed, weak, rejected], secret), false));
const batchChanges: Array<[string, Partial<StatementIntegrityBatch>]> = [
    ["user", { userId: "other" }], ["batch ID", { id: "other" }],
    ["account", { sourceAccountId: "other" }], ["last four", { sourceAccountLast4: "5678" }],
    ["file hash", { fileHash: "other" }], ["document type", { documentType: "XLS" }],
    ["source format", { sourceFormat: "TRANSACTION_TEMPLATE" }],
    ["reconciliation", { reconciliation: { status: "PARTIAL" } }],
    ["row count", { totalRows: 2 }], ["missing seal", { sourceIntegritySeal: null }],
    ["malformed seal", { sourceIntegritySeal: "v1:abc" }],
];
for (const [name, changed] of batchChanges) test(`seal detects ${name}`, () => assert.equal(verifyStatementSeal({ ...signed, ...changed }, rows, secret), false));
test("missing row is detected", () => assert.equal(verifyStatementSeal(signed, [row, weak], secret), false));
test("extra row is detected", () => assert.equal(verifyStatementSeal(signed, [...rows, { ...row, rowNumber: 4 }], secret), false));
test("duplicate row numbers are rejected", () => assert.throws(() => createStatementSeal(batch, [row, row, rejected], secret)));
test("wrong key cannot verify seal", () => assert.equal(verifyStatementSeal(signed, rows, "ef".repeat(32)), false));
test("invalid key is rejected", () => { assert.equal(isIntegritySecret("short"), false); assert.throws(() => createStatementSeal(batch, rows, "short")); });
test("reference-less row is covered by seal", () => assert.equal(verifyStatementSeal(signed, [row, { ...weak, rawData: { ...raw, reference: "0000", amount: "99" } }, rejected], secret), false));
test("rejected raw row is covered by seal", () => assert.equal(verifyStatementSeal(signed, [row, weak, { ...rejected, rawData: { amount: "changed" } }], secret), false));
test("valid strong row cross-check", () => assert.equal(getSourceRowIssue(batch, row, fingerprintFor), null));
test("valid weak row cross-check", () => assert.equal(getSourceRowIssue(batch, weak, fingerprintFor), null));
test("valid exact duplicate cross-check", () => assert.equal(getSourceRowIssue(batch, { ...row, status: "DUPLICATE", duplicateMatch: "EXACT" }, fingerprintFor), null));
test("rejected row skips financial cross-check", () => assert.equal(getSourceRowIssue(batch, rejected, fingerprintFor), null));
test("cross-check rejects changed amount", () => assert.ok(getSourceRowIssue(batch, { ...row, normalizedData: { ...normalized, amount: "26.00" } }, fingerprintFor)));
test("cross-check rejects changed reference metadata", () => assert.ok(getSourceRowIssue(batch, { ...row, sourceMetadata: { ...metadata, reference: "123457" } }, fingerprintFor)));
test("cross-check rejects incorrect fingerprint", () => assert.ok(getSourceRowIssue(batch, { ...row, sourceFingerprint: "wrong" }, fingerprintFor)));
test("weak identity requires possible duplicate review", () => assert.ok(getSourceRowIssue(batch, { ...weak, duplicateMatch: "NONE" }, fingerprintFor)));
test("weak identity cannot be exact duplicate", () => assert.ok(getSourceRowIssue(batch, { ...weak, status: "DUPLICATE", duplicateMatch: "EXACT" }, fingerprintFor)));
test("zero amount rejected", () => assert.ok(getSourceRowIssue(batch, { ...row, rawData: { ...raw, amount: "0.00" } }, fingerprintFor)));
test("excess precision rejected", () => assert.ok(getSourceRowIssue(batch, { ...row, rawData: { ...raw, amount: "25.501" } }, fingerprintFor)));
