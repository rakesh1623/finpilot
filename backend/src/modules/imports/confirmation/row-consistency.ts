/** Pure staged/final accounting checks. No database or application dependencies. */
export interface AccountingRow {
    id: string;
    rowNumber: number;
    status: string;
    transactionId: string | null;
    reviewStatus: string;
    duplicateMatch: string;
    duplicateResolution: string;
    reviewVersion: number;
    reviewedAt: Date | null;
    reviewedData: unknown;
}

export interface FinalCounts {
    importedRows: number;
    excludedRows: number;
    duplicateRows: number;
    rejectedRows: number;
}

function rowSetIssue(totalRows: number, rows: readonly AccountingRow[]): string | null {
    if (!Number.isSafeInteger(totalRows) || totalRows <= 0 || rows.length !== totalRows) {
        return "Source row count does not match the batch";
    }
    if (rows.some(r => !r.id || !Number.isSafeInteger(r.rowNumber) || r.rowNumber <= 0) ||
        new Set(rows.map(r => r.id)).size !== rows.length ||
        new Set(rows.map(r => r.rowNumber)).size !== rows.length) {
        return "Source row identities are invalid or repeated";
    }
    return null;
}

export function getStagedRowIssue(totalRows: number, rows: readonly AccountingRow[], bank: boolean): string | null {
    const setIssue = rowSetIssue(totalRows, rows);
    if (setIssue) return setIssue;
    for (const row of rows) {
        const issue = (message: string) => `Row ${row.rowNumber}: ${message}`;
        if (!["PENDING", "DUPLICATE", "REJECTED"].includes(row.status) || row.transactionId !== null) {
            return issue("Unexpected staged status or transaction link");
        }
        if (!Number.isSafeInteger(row.reviewVersion) || row.reviewVersion < 0) return issue("Invalid review version");
        if (!bank || row.status !== "PENDING") {
            // Initial bank exact duplicates historically carry PENDING, but are not reviewable.
            const validReview = row.reviewStatus === "NOT_REQUIRED" ||
                (bank && row.status === "DUPLICATE" && row.reviewStatus === "PENDING");
            if (!validReview || row.reviewVersion !== 0 || row.reviewedAt !== null ||
                row.reviewedData !== null || row.duplicateResolution !== "UNRESOLVED") {
                return issue("Non-reviewable row contains review decisions");
            }
            if (row.status === "DUPLICATE" && row.duplicateMatch !== "EXACT" && (bank || row.duplicateMatch !== "NONE")) return issue("Invalid exact duplicate status");
            if (row.status !== "DUPLICATE" && row.duplicateMatch !== "NONE") return issue("Unexpected duplicate classification");
            continue;
        }
        if (!["PENDING", "APPROVED", "EXCLUDED"].includes(row.reviewStatus) ||
            !["NONE", "POSSIBLE"].includes(row.duplicateMatch)) return issue("Invalid review or duplicate status");
        const decided = row.reviewStatus !== "PENDING";
        if (decided && (!(row.reviewedAt instanceof Date) || !Number.isFinite(row.reviewedAt.getTime()) || row.reviewVersion === 0 || row.reviewedData === null)) {
            return issue("Review decision is missing its saved data, version or timestamp");
        }
        if (!decided && row.reviewedAt !== null) return issue("Pending review has a decision timestamp");
        if (!decided && row.reviewVersion === 0 && (row.reviewedData !== null || row.duplicateResolution !== "UNRESOLVED")) {
            return issue("Unedited row contains saved review decisions");
        }
        if (!decided && row.reviewVersion > 0 && row.reviewedData === null) return issue("Edited row is missing saved review data");
        if (row.duplicateMatch === "NONE" && row.duplicateResolution !== "UNRESOLVED") return issue("Non-duplicate row has a duplicate resolution");
        if (row.duplicateMatch === "POSSIBLE") {
            const allowed = row.reviewStatus === "APPROVED" ? ["KEEP"] :
                row.reviewStatus === "EXCLUDED" ? ["EXCLUDE"] : ["UNRESOLVED", "KEEP"];
            if (!allowed.includes(row.duplicateResolution)) return issue("Duplicate resolution conflicts with review decision");
        }
    }
    return null;
}

export type FinalizationResult = { ok: true; counts: FinalCounts } | { ok: false; issue: string };

/** Verify the exact planned transitions against the rows actually persisted in the transaction. */
export function checkFinalization(input: {
    totalRows: number;
    bank: boolean;
    before: readonly AccountingRow[];
    after: readonly AccountingRow[];
    importedLinks: ReadonlyMap<string, string>;
    duplicateIds: readonly string[];
    ownedTransactionIds: ReadonlySet<string>;
    insertedCount: number;
}): FinalizationResult {
    const { totalRows, bank, before, after, importedLinks, duplicateIds, ownedTransactionIds, insertedCount } = input;
    const fail = (issue: string): FinalizationResult => ({ ok: false, issue });
    const initialIssue = getStagedRowIssue(totalRows, before, bank);
    if (initialIssue) return fail(initialIssue);
    const finalIssue = rowSetIssue(totalRows, after);
    if (finalIssue) return fail(finalIssue);
    const duplicates = new Set(duplicateIds);
    const links = [...importedLinks.values()];
    if (duplicates.size !== duplicateIds.length || !Number.isSafeInteger(insertedCount) || insertedCount < 0 ||
        importedLinks.size !== insertedCount || new Set(links).size !== links.length ||
        links.some(id => !id || !ownedTransactionIds.has(id)) || ownedTransactionIds.size !== links.length) {
        return fail("Inserted transaction counts or ownership/link identities do not match");
    }
    const afterById = new Map(after.map(row => [row.id, row]));
    const counts: FinalCounts = { importedRows: 0, excludedRows: 0, duplicateRows: 0, rejectedRows: 0 };
    let usedLinks = 0;
    let usedDuplicates = 0;
    for (const row of before) {
        const final = afterById.get(row.id);
        if (!final || final.rowNumber !== row.rowNumber) return fail("A source row was replaced or renumbered");
        const link = importedLinks.get(row.id);
        const duplicate = duplicates.has(row.id);
        let expected = row.status;
        if (row.status === "PENDING") {
            if (bank && row.reviewStatus === "EXCLUDED") {
                if (link !== undefined || duplicate) return fail("Excluded row was scheduled for import or duplicate handling");
                expected = "EXCLUDED";
            } else {
                if (bank && row.reviewStatus !== "APPROVED") return fail("Unreviewed row cannot be finalized");
                if ((link !== undefined) === duplicate) return fail("Approved/eligible row must have exactly one final outcome");
                expected = duplicate ? "DUPLICATE" : "IMPORTED";
                if (duplicate) usedDuplicates++;
                else usedLinks++;
            }
        } else if (link !== undefined || duplicate) return fail("An initially skipped row was scheduled again");
        if (final.status !== expected || final.transactionId !== (expected === "IMPORTED" ? link : null)) {
            return fail(`Row ${row.rowNumber}: final status or transaction link does not match its planned outcome`);
        }
        if (final.reviewStatus !== row.reviewStatus || final.duplicateResolution !== row.duplicateResolution || final.reviewVersion !== row.reviewVersion) {
            return fail(`Row ${row.rowNumber}: review decision changed during finalization`);
        }
        if (bank && expected === "DUPLICATE" && final.duplicateMatch !== "EXACT") return fail("Final bank duplicate is not marked exact");
        if (expected === "IMPORTED") counts.importedRows++;
        else if (expected === "EXCLUDED") counts.excludedRows++;
        else if (expected === "DUPLICATE") counts.duplicateRows++;
        else if (expected === "REJECTED") counts.rejectedRows++;
        else return fail("Nonterminal row remains after finalization");
    }
    if (usedLinks !== importedLinks.size || usedDuplicates !== duplicates.size || counts.importedRows !== insertedCount ||
        Object.values(counts).reduce((sum, count) => sum + count, 0) !== totalRows) {
        return fail("Final row counts or outcome plan do not match the source rows");
    }
    return { ok: true, counts };
}

/** Unfiltered review counters, independent of pagination and search. */
export function summarizeReviewRows(rows: readonly AccountingRow[]) {
    let pending = 0, approved = 0, excluded = 0, rejected = 0;
    let exactDuplicates = 0, possibleDuplicates = 0, unresolvedDuplicates = 0, imported = 0;
    for (const row of rows) {
        if (row.status === "REJECTED") rejected++;
        else if (row.status === "DUPLICATE") exactDuplicates++;
        else if (row.status === "IMPORTED") imported++;
        else if (row.status === "EXCLUDED") excluded++;
        else if (row.status === "PENDING") {
            if (row.reviewStatus === "APPROVED") approved++;
            else if (row.reviewStatus === "EXCLUDED") excluded++;
            else pending++;
            if (row.duplicateMatch === "POSSIBLE") {
                possibleDuplicates++;
                if (row.duplicateResolution !== "KEEP" && row.reviewStatus !== "EXCLUDED") unresolvedDuplicates++;
            }
        }
    }
    const reviewableRows = pending + approved + excluded + imported;
    const reviewedRows = approved + excluded + imported;
    return {
        totalRows: rows.length, reviewableRows, reviewedRows, pending, approved, excluded,
        rejected, exactDuplicates, possibleDuplicates, unresolvedDuplicates, imported,
        progressPercentage: reviewableRows === 0 ? 100 : Number((reviewedRows / reviewableRows * 100).toFixed(2)),
    };
}

export function isReviewReady(totalRows: number, status: string, rows: readonly AccountingRow[], policyAllowed: boolean): boolean {
    const summary = summarizeReviewRows(rows);
    return status === "REVIEW" && policyAllowed && !getStagedRowIssue(totalRows, rows, true) &&
        summary.pending === 0 && summary.unresolvedDuplicates === 0;
}
