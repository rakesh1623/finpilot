
import { AppError } from "../../../utils/AppError.js";

import type {
    ColumnField,
    ColumnMapping,
    DetectedHeader,
    SpreadsheetCell,
} from "./spreadsheet.types.js";

export const COLUMN_ALIASES: Record<
    ColumnField,
    readonly string[]
> = {
    date: [
        "date",
        "transaction date",
        "txn date",
        "posting date",
        "transaction_date",
    ],

    description: [
        "description",
        "narration",
        "particulars",
        "details",
        "remarks",
        "transaction details",
        "transaction description",
    ],

    amount: [
        "amount",
        "transaction amount",
        "txn amount",
    ],

    type: [
        "type",
        "transaction type",
        "dr cr",
        "debit credit",
        "cr dr",
    ],

    debit: [
        "debit",
        "debit amount",
        "withdrawal",
        "withdrawal amt",
        "withdrawal amount",
        "dr amount",
        "money out",
    ],

    credit: [
        "credit",
        "credit amount",
        "deposit",
        "deposit amt",
        "deposit amount",
        "cr amount",
        "money in",
    ],

    merchant: [
        "merchant",
        "merchant name",
        "payee",
    ],

    category: [
        "category",
        "transaction category",
    ],

    currency: [
        "currency",
        "currency code",
    ],

    reference: [
        "reference",
        "reference number",
        "reference no",
        "ref no",
        "chq ref no",
        "cheque reference number",
        "transaction id",
        "utr",
    ],

    valueDate: [
        "value date",
        "value dt",
    ],

    balance: [
        "balance",
        "closing balance",
        "running balance",
        "available balance",
    ],
};

export function normalizeHeader(
    value: unknown
): string {
    return String(value ?? "")
        .normalize("NFKC")
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .trim();
}

const aliasLookup = new Map<
    string,
    ColumnField
>();

for (const [field, aliases] of Object.entries(
    COLUMN_ALIASES
)) {
    for (const alias of aliases) {
        aliasLookup.set(
            normalizeHeader(alias),
            field as ColumnField
        );
    }
}

export function mapColumns(
    row: SpreadsheetCell[]
): {
    mapping: ColumnMapping;
    ambiguous: boolean;
} {
    const mapping: ColumnMapping = {};

    let ambiguous = false;

    row.forEach((cell, index) => {
        const header = normalizeHeader(cell);

        const field = aliasLookup.get(header);

        if (!field) return;

        if (mapping[field] !== undefined) {
            ambiguous = true;
            return;
        }

        mapping[field] = index;
    });

    return {
        mapping,
        ambiguous,
    };
}

export function detectHeader(
    rows: SpreadsheetCell[][]
): DetectedHeader {
    const maximumHeaderRows = 50;

    const scanLimit = Math.min(
        rows.length,
        maximumHeaderRows
    );

    for (
        let rowIndex = 0;
        rowIndex < scanLimit;
        rowIndex++
    ) {
        const row = rows[rowIndex];

        const { mapping, ambiguous } =
            mapColumns(row);

        const hasBaseFields =
            mapping.date !== undefined &&
            mapping.description !== undefined;

        const hasStandardAmount =
            mapping.amount !== undefined &&
            mapping.type !== undefined;

        const hasBankAmounts =
            mapping.debit !== undefined &&
            mapping.credit !== undefined;

        if (
            !hasBaseFields ||
            (!hasStandardAmount && !hasBankAmounts)
        ) {
            continue;
        }

        if (
            ambiguous ||
            (hasStandardAmount && hasBankAmounts)
        ) {
            throw new AppError(
                400,
                "Ambiguous transaction columns. Please review the spreadsheet headers."
            );
        }

        const headers = row.map(normalizeHeader);

        const isHdfc =
            headers.includes("narration") &&
            headers.includes("chq ref no") &&
            headers.includes("value dt") &&
            headers.includes("withdrawal amt") &&
            headers.includes("deposit amt") &&
            headers.includes("closing balance");

        return {
            rowIndex,
            mapping,
            format: hasBankAmounts
                ? "BANK_STATEMENT"
                : "TRANSACTION_TEMPLATE",
            bank: isHdfc ? "HDFC" : null,
        };
    }

    throw new AppError(
        400,
        "Transaction headers could not be detected. Include a date, description and either amount/type or debit/credit columns."
    );
}
