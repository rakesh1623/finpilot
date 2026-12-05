import assert from "node:assert/strict";
import { test } from "node:test";
import { createStatementSeal, verifyStatementSeal } from "../src/modules/imports/source/source-integrity.js";
import { buildFallbackIndex, findFallbackMatches, getFallbackIdentity, encodeFallbackCandidates, readFallbackCandidates, hasNewFallbackCandidate, type DuplicateCandidate } from "../src/modules/imports/source/fallback-duplicate.js";

const metadata = { originalDate: "2026-07-01", originalAmount: "365.00", originalType: "INCOME", currency: "INR", balance: "12345.67", originalNarration: "INTEREST CREDIT" };
const base: DuplicateCandidate = { id: "old", sourceAccountId: "account-a", sourceFingerprint: null, sourceMetadata: metadata };
const incoming = { ...base, id: "new" };
const matches = (source = incoming, candidates = [base]) => findFallbackMatches(source, buildFallbackIndex(candidates));
const withMeta = (changes: Record<string, unknown>) => ({ ...incoming, sourceMetadata: { ...metadata, ...changes } });

test("reference-less source produces secondary identity", () => assert.ok(getFallbackIdentity(incoming)));
test("identical reference-less source is a possible match", () => assert.deepEqual(matches(), [{ id: "old", narrationMatches: true }]));
test("PDF line wrapping and case normalize", () => assert.equal(matches(withMeta({ originalNarration: "interest\n cre dit" }))[0].narrationMatches, true));
test("different narration still produces financial candidate", () => assert.deepEqual(matches(withMeta({ originalNarration: "OTHER NARRATION" })), [{ id: "old", narrationMatches: false }]));
test("empty narration is not matching evidence", () => assert.equal(matches(withMeta({ originalNarration: " " }))[0].narrationMatches, false));
test("missing narration still allows financial candidate", () => assert.equal(matches(withMeta({ originalNarration: undefined })).length, 1));
test("amount formatting normalized", () => assert.equal(matches(withMeta({ originalAmount: "365" })).length, 1));
test("balance grouping normalized", () => assert.equal(matches(withMeta({ balance: "12,345.67" })).length, 1));
test("Indian and Western grouping normalize equally", () => {
    const a = withMeta({ balance: "12,34,567.89" });
    const b = { ...base, sourceMetadata: { ...metadata, balance: "1,234,567.89" } };
    assert.equal(matches(a, [b]).length, 1);
});
test("negative balances supported", () => {
    const a = withMeta({ balance: "-12,345.67" });
    const b = { ...base, sourceMetadata: { ...metadata, balance: "-12345.67" } };
    assert.equal(matches(a, [b]).length, 1);
});
test("zero running balance supported", () => assert.ok(getFallbackIdentity(withMeta({ balance: "0" }))));
for (const [field, value] of Object.entries({ originalDate: "2026-07-02", originalAmount: "365.01", originalType: "EXPENSE", balance: "12345.68", currency: "USD" })) {
    test(`different ${field} does not match`, () => assert.equal(matches(withMeta({ [field]: value })).length, 0));
}
for (const [field, value] of [["originalDate", "2026-02-30"], ["originalAmount", "0"], ["originalAmount", "-1"], ["originalAmount", "1.001"], ["balance", ""], ["balance", "12,34"], ["balance", "NaN"], ["balance", 12345.67]] as const) {
    test(`invalid ${field} ${String(value)} produces no identity`, () => assert.equal(getFallbackIdentity(withMeta({ [field]: value })), null));
}
test("missing account produces no identity", () => assert.equal(getFallbackIdentity({ ...incoming, sourceAccountId: null }), null));
test("different account does not match", () => assert.equal(matches({ ...incoming, sourceAccountId: "account-b" }).length, 0));
test("missing metadata produces no identity", () => assert.equal(getFallbackIdentity({ ...incoming, sourceMetadata: null }), null));
test("weak incoming matches strong existing", () => assert.equal(matches(incoming, [{ ...base, sourceFingerprint: "strong-a" }]).length, 1));
test("strong incoming matches weak existing", () => assert.equal(matches({ ...incoming, sourceFingerprint: "strong-a" }).length, 1));
test("distinct strong identities are not secondary candidates", () => assert.equal(matches({ ...incoming, sourceFingerprint: "strong-a" }, [{ ...base, sourceFingerprint: "strong-b" }]).length, 0));
test("same strong identity remains governed by strong deduplication", () => assert.equal(matches({ ...incoming, sourceFingerprint: "strong-a" }, [{ ...base, sourceFingerprint: "strong-a" }]).length, 0));
test("same-batch lookup ignores self", () => assert.deepEqual(findFallbackMatches(incoming, buildFallbackIndex([incoming, base]), "new"), [{ id: "old", narrationMatches: true }]));
test("multiple matching rows are preserved as candidates", () => assert.equal(matches(incoming, [base, { ...base, id: "old-2" }]).length, 2));
test("candidate snapshot is sorted and deduplicated", () => assert.equal(encodeFallbackCandidates(["b", "a", "b"]), '["a","b"]'));
test("known candidate can be explicitly kept", () => assert.equal(hasNewFallbackCandidate({ fallbackCandidateIds: '["old"]' }, matches()), false));
test("new candidate after upload blocks confirmation", () => assert.equal(hasNewFallbackCandidate({ fallbackCandidateIds: "[]" }, matches()), true));
test("pre-milestone batch with newly discovered candidate blocks confirmation", () => assert.equal(hasNewFallbackCandidate({}, matches()), true));
test("no current candidates does not block confirmation", () => assert.equal(hasNewFallbackCandidate({}, []), false));
test("deleted candidates do not block confirmation", () => assert.equal(hasNewFallbackCandidate({ fallbackCandidateIds: '["old"]' }, []), false));
test("malformed candidate snapshot is treated as empty", () => assert.equal(readFallbackCandidates({ fallbackCandidateIds: "bad json" }).size, 0));
test("non-string candidate IDs are treated as invalid", () => assert.equal(readFallbackCandidates({ fallbackCandidateIds: '["old",1]' }).size, 0));
test("edited display description does not influence matching", () => assert.equal(matches({ ...incoming, sourceMetadata: { ...metadata, description: "EDITED" } }).length, 1));

const sealedBatch = { id: "test-batch", userId: "test-user", sourceFormat: "BANK_STATEMENT", totalRows: 1, sourceAccountId: "account-a" };
const sealedRow = { rowNumber: 1, status: "PENDING", rawData: { fallbackCandidateIds: encodeFallbackCandidates(["old"]) }, normalizedData: {}, fingerprint: "legacy", sourceFingerprint: null, sourceMetadata: metadata, duplicateMatch: "POSSIBLE" };
const key = "ab".repeat(32);
test("candidate snapshot is covered by existing v1 seal", () => {
    const batch = { ...sealedBatch, sourceIntegritySeal: createStatementSeal(sealedBatch, [sealedRow], key) };
    assert.equal(verifyStatementSeal(batch, [sealedRow], key), true);
    assert.equal(verifyStatementSeal(batch, [{ ...sealedRow, rawData: { fallbackCandidateIds: '["old","new"]' } }], key), false);
});
test("legitimate review fields do not change sealed candidate snapshot", () => {
    const batch = { ...sealedBatch, sourceIntegritySeal: createStatementSeal(sealedBatch, [sealedRow], key) };
    const reviewed = { ...sealedRow, reviewedData: { merchant: "Edited" }, reviewStatus: "APPROVED", duplicateResolution: "KEEP" };
    assert.equal(verifyStatementSeal(batch, [reviewed], key), true);
});
