
import {
    AppError,
} from "../../../utils/AppError.js";
import {
    toPaise as exactToPaise,
    formatPaise as exactFormatPaise,
} from "../../../utils/financial-math.js";

import {
    normalizeAmount,
} from "../spreadsheet/spreadsheet.normalizer.js";

import type {
    BankStatementTransaction,
    StatementSummary,
    ReconciliationResult,
} from "../pdf/pdf.types.js";

export function toPaise(
    value: string
): bigint {
    const text = value.trim();

    const negative =
        text.startsWith("-");

    const normalized =
        normalizeAmount(
            negative
                ? text.slice(1)
                : text
        );

    if (!normalized) {
        throw new AppError(
            422,
            "Invalid amount encountered during statement reconciliation"
        );
    }

    // Keep the existing bank-specific normalizer and public error contract.
    try {
        return exactToPaise(negative ? `-${normalized}` : normalized);
    } catch {
        throw new AppError(422, "Invalid amount encountered during statement reconciliation");
    }
}

export function formatPaise(value: bigint): string {
    return exactFormatPaise(value);
}

export function reconcileStatement(
    transactions: BankStatementTransaction[],
    summary: StatementSummary
): ReconciliationResult {
    const errors: string[] = [];

    let debitCount = 0;
    let creditCount = 0;

    let debitTotal = 0n;
    let creditTotal = 0n;

    let balanceMismatchCount = 0;

    let previousBalance = toPaise(
        summary.openingBalance
    );

    for (
        let index = 0;
        index < transactions.length;
        index++
    ) {
        const transaction =
            transactions[index];

        const debit = toPaise(
            transaction.debit || "0"
        );

        const credit = toPaise(
            transaction.credit || "0"
        );

        if (
            debit < 0n ||
            credit < 0n ||
            (debit > 0n) === (credit > 0n)
        ) {
            throw new AppError(
                422,
                `Invalid debit or credit values at transaction ${index + 1}`
            );
        }

        const actualBalance = toPaise(
            transaction.balance
        );

        const expectedBalance =
            previousBalance +
            credit -
            debit;

        if (
            expectedBalance !==
            actualBalance
        ) {
            balanceMismatchCount++;

            errors.push(
                `Running balance mismatch at transaction ${index + 1}, page ${transaction.sourcePage}`
            );
        }

        if (debit > 0n) {
            debitCount++;
            debitTotal += debit;
        }

        if (credit > 0n) {
            creditCount++;
            creditTotal += credit;
        }

        previousBalance =
            actualBalance;
    }

    if (
        transactions.length !==
        summary.debitCount +
        summary.creditCount
    ) {
        errors.push(
            "Transaction count does not match statement summary"
        );
    }

    if (
        debitCount !==
        summary.debitCount
    ) {
        errors.push(
            "Debit count mismatch"
        );
    }

    if (
        creditCount !==
        summary.creditCount
    ) {
        errors.push(
            "Credit count mismatch"
        );
    }

    if (
        debitTotal !==
        toPaise(summary.debitTotal)
    ) {
        errors.push(
            "Total debit amount mismatch"
        );
    }

    if (
        creditTotal !==
        toPaise(summary.creditTotal)
    ) {
        errors.push(
            "Total credit amount mismatch"
        );
    }

    if (
        previousBalance !==
        toPaise(summary.closingBalance)
    ) {
        errors.push(
            "Closing balance mismatch"
        );
    }

    const calculatedClosingBalance =
        toPaise(
            summary.openingBalance
        ) +
        creditTotal -
        debitTotal;

    if (
        calculatedClosingBalance !==
        toPaise(summary.closingBalance)
    ) {
        errors.push(
            "Statement-wide balance calculation mismatch"
        );
    }

    return {
        status:
            errors.length === 0
                ? "PASSED"
                : "FAILED",

        transactionCount:
            transactions.length,

        debitCount,
        creditCount,

        debitTotal:
            formatPaise(debitTotal),

        creditTotal:
            formatPaise(creditTotal),

        openingBalance:
            formatPaise(
                toPaise(
                    summary.openingBalance
                )
            ),

        closingBalance:
            formatPaise(
                previousBalance
            ),

        balanceMismatchCount,

        errors,
    };
}
