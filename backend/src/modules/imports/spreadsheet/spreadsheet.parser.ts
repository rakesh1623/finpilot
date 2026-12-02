
import { AppError } from "../../../utils/AppError.js";

import {
    detectHeader,
    normalizeHeader,
} from "./spreadsheet.columns.js";

import {
    normalizeDate,
    normalizeAmount,
    normalizeTransactionType,
    normalizeDescription,
    isEmptyAmount,
} from "./spreadsheet.normalizer.js";

import type {
    ColumnField,
    ColumnMapping,
    SpreadsheetCell,
    SpreadsheetData,
    ParsedImportRow,
} from "./spreadsheet.types.js";

const MAX_TRANSACTIONS = 1000;

function getCell(
    row: SpreadsheetCell[],
    mapping: ColumnMapping,
    field: ColumnField
): SpreadsheetCell {
    const index = mapping[field];

    if (index === undefined) {
        return null;
    }

    return row[index] ?? null;
}

function isBlankRow(
    row: SpreadsheetCell[]
): boolean {
    return row.every(
        (cell) =>
            cell === null ||
            String(cell).trim() === ""
    );
}

function isSeparatorRow(
    row: SpreadsheetCell[]
): boolean {
    const values = row
        .map((cell) =>
            String(cell ?? "").trim()
        )
        .filter(Boolean);

    return (
        values.length > 0 &&
        values.every((value) =>
            /^[*=_-]{3,}$/.test(value)
        )
    );
}

function isStatementSummary(
    row: SpreadsheetCell[]
): boolean {
    return row.some(
        (cell) =>
            normalizeHeader(cell) ===
            "statement summary"
    );
}

function normalizeBankAmounts(
    debit: SpreadsheetCell,
    credit: SpreadsheetCell
): {
    amount: string;
    type: string;
} {
    const hasDebit = !isEmptyAmount(debit);

    const hasCredit = !isEmptyAmount(credit);

    // Reject both populated and both empty.
    if (hasDebit === hasCredit) {
        return {
            amount: "",
            type: "",
        };
    }

    if (hasDebit) {
        return {
            amount: normalizeAmount(debit),
            type: "EXPENSE",
        };
    }

    return {
        amount: normalizeAmount(credit),
        type: "INCOME",
    };
}

export function parseFlexibleSpreadsheet(
    spreadsheet: SpreadsheetData
): ParsedImportRow[] {
    const { rows } = spreadsheet;

    const header = detectHeader(rows);

    const { mapping } = header;

    const bankStatement =
        header.format === "BANK_STATEMENT";

    const transactions: ParsedImportRow[] = [];

    const originalHeaders =
        rows[header.rowIndex].map(
            normalizeHeader
        );

    for (
        let index = header.rowIndex + 1;
        index < rows.length;
        index++
    ) {
        const row = rows[index];

        // Known HDFC footer boundary.
        if (
            header.bank === "HDFC" &&
            isStatementSummary(row)
        ) {
            break;
        }

        if (
            isBlankRow(row) ||
            isSeparatorRow(row)
        ) {
            continue;
        }

        // Ignore an identical repeated header.
        const repeatedHeader =
            Object.values(mapping).every(
                (column) =>
                    normalizeHeader(
                        row[column]
                    ) ===
                    originalHeaders[column]
            );

        if (repeatedHeader) {
            continue;
        }

        const date = getCell(
            row,
            mapping,
            "date"
        );

        const description = getCell(
            row,
            mapping,
            "description"
        );

        const debit = getCell(
            row,
            mapping,
            "debit"
        );

        const credit = getCell(
            row,
            mapping,
            "credit"
        );

        const financialData = bankStatement
            ? normalizeBankAmounts(
                debit,
                credit
            )
            : {
                amount: normalizeAmount(
                    getCell(
                        row,
                        mapping,
                        "amount"
                    )
                ),

                type:
                    normalizeTransactionType(
                        getCell(
                            row,
                            mapping,
                            "type"
                        )
                    ),
            };

        const currency = String(
            getCell(
                row,
                mapping,
                "currency"
            ) ?? ""
        )
            .trim()
            .toUpperCase();

        const rawData: Record<
            string,
            string
        > = {
            date: normalizeDate(
                date,
                spreadsheet.isExcel,
                spreadsheet.date1904
            ),

            description:
                normalizeDescription(
                    description
                ),

            amount: financialData.amount,

            type: financialData.type,

            merchant: normalizeDescription(
                getCell(
                    row,
                    mapping,
                    "merchant"
                )
            ),

            category: normalizeDescription(
                getCell(
                    row,
                    mapping,
                    "category"
                )
            ),

            currency: currency || "INR",

            // Preserve original values for
            // debugging and future review.
            sourceDate: String(date ?? ""),

            sourceDescription: String(
                description ?? ""
            ),

            sourceFormat: header.format,
        };

        if (bankStatement) {
            rawData.sourceBank =
                header.bank ?? "UNKNOWN";

            const referenceCell = getCell(
                row,
                mapping,
                "reference"
            );

            rawData.reference =
                typeof referenceCell === "number" &&
                    (
                        !Number.isSafeInteger(referenceCell) ||
                        Math.abs(referenceCell) >= 1e15
                    )
                    ? ""
                    : String(referenceCell ?? "").trim();

            rawData.debit =
                String(debit ?? "");

            rawData.credit =
                String(credit ?? "");

            rawData.balance = String(
                getCell(
                    row,
                    mapping,
                    "balance"
                ) ?? ""
            );

            rawData.valueDate = normalizeDate(
                getCell(
                    row,
                    mapping,
                    "valueDate"
                ),
                spreadsheet.isExcel,
                spreadsheet.date1904
            );

            // Bank statement confirmation
            // remains disabled until financial
            // nature review is implemented.
            rawData.statementReviewRequired =
                "true";
        }

        const unsupportedCell =
            Object.values(mapping).some(
                (column) =>
                    row[column] ===
                    "[UNSUPPORTED_CELL]"
            );

        if (unsupportedCell) {
            // Force existing Zod validation
            // to reject this row.
            rawData.type = "";

            rawData.sourceError =
                "Formula or invalid Excel cell";
        }

        transactions.push({
            rowNumber: index + 1,
            rawData,
        });

        if (
            transactions.length >
            MAX_TRANSACTIONS
        ) {
            throw new AppError(
                400,
                "Maximum 1000 transactions per import"
            );
        }
    }

    if (transactions.length === 0) {
        throw new AppError(
            400,
            "No transactions found in spreadsheet"
        );
    }

    return transactions;
}
