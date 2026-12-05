export interface StatementConfirmationPolicy {
    allowed: boolean;
    blockReason: string | null;
    warning: string | null;
}

function blocked(blockReason: string): StatementConfirmationPolicy {
    return { allowed: false, blockReason, warning: null };
}

/** Validate the persisted parser report, not a client-provided status. */
export function getStatementConfirmationPolicy(
    reconciliation: unknown,
    expectedRows: number
): StatementConfirmationPolicy {
    if (!reconciliation || typeof reconciliation !== "object" ||
        Array.isArray(reconciliation)) {
        return blocked("Statement reconciliation is missing or invalid. Re-upload a verifiable statement.");
    }

    const report = reconciliation as Record<string, unknown>;

    if (report.status === "FAILED") {
        return blocked("Statement reconciliation failed. Upload a corrected statement before importing.");
    }
    if (report.status === "NOT_AVAILABLE") {
        return blocked("Statement reconciliation is unavailable. Upload a statement with verifiable balances.");
    }
    if (report.status !== "PASSED" && report.status !== "PARTIAL") {
        return blocked("Statement reconciliation status is invalid.");
    }

    if (!Number.isSafeInteger(expectedRows) || expectedRows <= 0 ||
        report.transactionCount !== expectedRows ||
        typeof report.summaryVerified !== "boolean" ||
        !Array.isArray(report.errors) ||
        !report.errors.every(error => typeof error === "string")) {
        return blocked("Statement reconciliation report is incomplete or inconsistent with the source row count.");
    }

    // The parser contract permits an omitted mismatch count. If present,
    // it must be zero. PARTIAL specifically requires evidence of a check.
    if (report.balanceMismatchCount !== undefined &&
        report.balanceMismatchCount !== 0) {
        return blocked("Statement running balances are inconsistent or invalid.");
    }

    if (report.status === "PASSED") {
        if (!report.summaryVerified || report.errors.length > 0) {
            return blocked("Statement reconciliation report contradicts its passed status.");
        }
        return { allowed: true, blockReason: null, warning: null };
    }

    if (report.balanceMismatchCount !== 0) {
        return blocked("Partial reconciliation does not establish that running balances match.");
    }

    return {
        allowed: true,
        blockReason: null,
        warning: "Partial reconciliation: the statement summary may not be independently verified. Check the source statement before confirming.",
    };
}
