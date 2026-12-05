import assert from "node:assert/strict";
import { test } from "node:test";
import { generateSourceFingerprint } from "../src/modules/imports/source/source-fingerprint.js";
import { getSourceRowIssue, createStatementSeal, verifyStatementSeal } from "../src/modules/imports/source/source-integrity.js";
import { reviewActionSchema, storedReviewDataSchema } from "../src/modules/imports/review/review.validation.js";
import { normalizedImportRowSchema } from "../src/modules/imports/import.validation.js";

const batch = { id: "synthetic-batch", userId: "synthetic-user", sourceFormat: "BANK_STATEMENT", totalRows: 1, sourceAccountId: "synthetic-account" };
const raw = { date: "2026-01-01", amount: "25.50", type: "EXPENSE", currency: "INR", sourceBank: "HDFC", description: "UPI SHOP", reference: "123456789", balance: "100.00" };
const normalized = { date: raw.date, amount: raw.amount, type: raw.type, currency: raw.currency, description: raw.description, merchant: null, category: null, categoryId: null };
const metadata = { originalNarration: raw.description, reference: raw.reference, originalDate: raw.date, originalAmount: raw.amount, originalType: raw.type, currency: raw.currency, balance: raw.balance, sourcePage: "", sourceEndPage: "" };
const row = { rowNumber: 1, rawData: raw, normalizedData: normalized, fingerprint: "legacy", status: "PENDING", sourceFingerprint: generateSourceFingerprint(batch.sourceAccountId, raw), sourceMetadata: metadata, duplicateMatch: "NONE" };
const effective = { description: "Reviewed", merchant: null, categoryId: null, nature: "TRANSFER", paymentMethod: "UPI" };

test("real fingerprint and normalized schema agree", () => {
    assert.ok(row.sourceFingerprint);
    assert.ok(normalizedImportRowSchema.safeParse(normalized).success);
    assert.equal(getSourceRowIssue(batch, row, generateSourceFingerprint), null);
});
test("real reference-less row remains valid with possible duplicate review", () => {
    const weak = { ...row, rawData: { ...raw, reference: "000000" }, sourceMetadata: { ...metadata, reference: "000000" }, sourceFingerprint: null, duplicateMatch: "POSSIBLE" };
    assert.equal(generateSourceFingerprint(batch.sourceAccountId, weak.rawData), null);
    assert.equal(getSourceRowIssue(batch, weak, generateSourceFingerprint), null);
    const key = "ab".repeat(32);
    assert.ok(verifyStatementSeal({ ...batch, sourceIntegritySeal: createStatementSeal(batch, [weak], key) }, [weak], key));
});
test("real fingerprint rejects changed account", () => assert.ok(getSourceRowIssue({ ...batch, sourceAccountId: "different" }, row, generateSourceFingerprint)));
test("complete stored review accepted", () => assert.ok(storedReviewDataSchema.safeParse(effective).success));
test("incomplete stored review rejected", () => assert.equal(storedReviewDataSchema.safeParse({ description: "Reviewed" }).success, false));
test("invalid stored nature rejected", () => assert.equal(storedReviewDataSchema.safeParse({ ...effective, nature: "OTHER" }).success, false));
test("invalid stored merchant rejected", () => assert.equal(storedReviewDataSchema.safeParse({ ...effective, merchant: 123 }).success, false));
for (const field of ["amount", "date", "type", "currency", "reference", "balance", "sourceAccountId", "sourceFingerprint", "originalNarration"]) {
    test(`review API rejects immutable ${field}`, () => assert.equal(reviewActionSchema.safeParse({ action: "SAVE", expectedVersion: 0, changes: { [field]: "changed" } }).success, false));
    test(`stored review rejects immutable ${field}`, () => assert.equal(storedReviewDataSchema.safeParse({ ...effective, [field]: "changed" }).success, false));
}
