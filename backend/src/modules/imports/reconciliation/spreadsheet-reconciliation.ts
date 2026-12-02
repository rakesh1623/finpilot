
import {
    toPaise,
    formatPaise,
} from "./balance-reconciliation.js";

import {
    isEmptyAmount,
} from "../spreadsheet/spreadsheet.normalizer.js";

import type {
    ParsedImportRow,
} from "../spreadsheet/spreadsheet.types.js";

import type {
    DocumentReconciliation,
} from "../source/source.types.js";

export function reconcileSpreadsheet(
    rows: ParsedImportRow[]
): DocumentReconciliation {
    const base = {
        transactionCount: rows.length,
        summaryVerified: false,
    };

    if (
        rows.length === 0 ||
        rows.every(
            (row) => !row.rawData.balance?.trim()
        )
    ) {
        return {
            ...base,

            status: "NOT_AVAILABLE",

            errors: [
                "No running balance information available",
            ],
        };
    }

    let openingBalance: bigint | null = null;
    let previousBalance: bigint | null = null;

    let debitTotal = 0n;
    let creditTotal = 0n;

    let debitCount = 0;
    let creditCount = 0;

    let balanceMismatchCount = 0;

    const errors: string[] = [];

    function parseOptionalAmount(
        value: string
    ): bigint {
        return isEmptyAmount(value)
            ? 0n
            : toPaise(value);
    }

    for (const row of rows) {
        const data = row.rawData;

        try {
            const debit =
                parseOptionalAmount(
                    data.debit ?? ""
                );

            const credit =
                parseOptionalAmount(
                    data.credit ?? ""
                );

            if (
                debit < 0n ||
                credit < 0n ||
                (debit > 0n) === (credit > 0n) ||
                !data.balance?.trim()
            ) {
                throw new Error(
                    "Invalid statement row"
                );
            }

            const balance = toPaise(
                data.balance
            );

            if (previousBalance === null) {
                openingBalance =
                    balance - credit + debit;
            } else {
                const expected: bigint =
                    previousBalance +
                    credit -
                    debit;

                if (expected !== balance) {
                    balanceMismatchCount++;

                    errors.push(
                        `Running balance mismatch at row ${row.rowNumber}`
                    );
                }
            }

            if (debit > 0n) {
                debitCount++;
                debitTotal += debit;
            }

            if (credit > 0n) {
                creditCount++;
                creditTotal += credit;
            }

            previousBalance = balance;

        } catch {
            return {
                ...base,

                status: "FAILED",

                errors: [
                    ...errors,
                    `Invalid financial values at row ${row.rowNumber}`,
                ],
            };
        }
    }

    return {
        ...base,

        status:
            errors.length === 0
                ? "PARTIAL"
                : "FAILED",

        debitCount,
        creditCount,

        debitTotal:
            formatPaise(debitTotal),

        creditTotal:
            formatPaise(creditTotal),

        openingBalance:
            formatPaise(openingBalance ?? 0n),

        closingBalance:
            formatPaise(previousBalance ?? 0n),

        balanceMismatchCount,

        errors,
    };
}
