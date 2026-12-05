import { AppError } from "../../../utils/AppError.js";
import { normalizedImportRowSchema } from "../import.validation.js";
import { generateSourceFingerprint } from "./source-fingerprint.js";
import type { StatementConfirmationPolicy } from "./reconciliation-policy.js";
import {
    createStatementSeal,
    verifyStatementSeal,
    isIntegritySecret,
    getSourceRowIssue,
    type StatementIntegrityBatch,
    type StatementIntegrityRow,
} from "./source-integrity.js";

function blocked(blockReason: string): StatementConfirmationPolicy {
    return { allowed: false, blockReason, warning: null };
}

function validateRows(batch: StatementIntegrityBatch, rows: readonly StatementIntegrityRow[]): string | null {
    for (const row of rows) {
        if (row.status !== "REJECTED" && !normalizedImportRowSchema.safeParse(row.normalizedData).success) {
            return `Invalid normalized source data in row ${row.rowNumber}.`;
        }
        const issue = getSourceRowIssue(batch, row, generateSourceFingerprint);
        if (issue) return `Source integrity check failed in row ${row.rowNumber}: ${issue}.`;
    }
    return null;
}

export function sealNewStatement(batch: StatementIntegrityBatch, rows: readonly StatementIntegrityRow[]): string {
    const secret = process.env.IMPORT_INTEGRITY_SECRET;
    if (!isIntegritySecret(secret)) throw new AppError(503, "Statement integrity verification is unavailable. Contact support.");
    const issue = validateRows(batch, rows);
    if (issue) throw new AppError(409, issue);
    try {
        return createStatementSeal(batch, rows, secret);
    } catch {
        throw new AppError(409, "Invalid statement source snapshot. Re-upload the statement.");
    }
}

export function getStatementIntegrityPolicy(batch: StatementIntegrityBatch, rows: readonly StatementIntegrityRow[]): StatementConfirmationPolicy {
    if (!batch.sourceIntegritySeal) {
        return blocked("This statement has no source integrity seal. Cancel this pending import and re-upload the original statement.");
    }
    const secret = process.env.IMPORT_INTEGRITY_SECRET;
    if (!isIntegritySecret(secret)) return blocked("Statement integrity verification is unavailable. Contact support.");
    if (!verifyStatementSeal(batch, rows, secret)) {
        return blocked("Statement source integrity verification failed. No financial records were changed. Re-upload the original statement or contact support.");
    }
    const issue = validateRows(batch, rows);
    return issue ? blocked(issue) : { allowed: true, blockReason: null, warning: null };
}

export function requireStatementIntegrity(batch: StatementIntegrityBatch, rows: readonly StatementIntegrityRow[]): StatementConfirmationPolicy {
    const policy = getStatementIntegrityPolicy(batch, rows);
    if (!policy.allowed) {
        throw new AppError(409, policy.blockReason ?? "Statement source integrity verification failed");
    }
    return policy;
}
