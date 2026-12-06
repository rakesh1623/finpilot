
import path from "node:path";
import { AppError } from "../../utils/AppError.js";
import { normalizeDate } from "./spreadsheet/spreadsheet.normalizer.js";

import {
    parseTransactionFile as parseLegacyFile,
} from "./import.legacy-parser.js";

import {
    readSpreadsheet,
} from "./spreadsheet/spreadsheet.reader.js";

import {
    normalizeHeader,
} from "./spreadsheet/spreadsheet.columns.js";

import {
    parseFlexibleSpreadsheet,
} from "./spreadsheet/spreadsheet.parser.js";

import type {
    ParsedImportRow,
    SpreadsheetData,
} from "./spreadsheet/spreadsheet.types.js";

import {
    parseHdfcPdf,
} from "./pdf/hdfc-pdf.parser.js";

export type {
    ParsedImportRow,
} from "./spreadsheet/spreadsheet.types.js";

export async function parseTransactionFile(
    filename: string,
    buffer: Buffer,
    preRead?: SpreadsheetData
): Promise<ParsedImportRow[]> {
    const extension = path
        .extname(filename)
        .toLowerCase();

    if (extension === ".pdf") {
        const result = await parseHdfcPdf(
            buffer
        );

        return result.rows;
    }

    const spreadsheet = preRead ?? readSpreadsheet(
        filename,
        buffer
    );

    const firstRow =
        spreadsheet.rows[0] ?? [];

    const headers =
        firstRow.map(normalizeHeader);

    const canonicalHeaders = [
        "date",
        "description",
        "amount",
        "type",
    ];

    const optionalHeaders = [
        "merchant",
        "category",
        "currency",
    ];

    const recognizedHeaders = [
        ...canonicalHeaders,
        ...optionalHeaders,
    ];

    const isLegacyTemplate =
        canonicalHeaders.every(
            (header) =>
                headers.includes(header)
        ) &&
        headers
            .filter(Boolean)
            .every((header) =>
                recognizedHeaders.includes(
                    header
                )
            );

    if (isLegacyTemplate && extension === ".csv") {
        return parseLegacyFile(
            filename,
            buffer
        );
    }

    if (isLegacyTemplate && extension === ".xlsx") {
        // Reuse the bounded first-sheet representation instead of loading every sheet
        // a second time with ExcelJS. Preserve canonical template field names and row IDs.
        const nonEmpty = headers.filter(Boolean);
        if (new Set(nonEmpty).size !== nonEmpty.length) throw new AppError(400, "Duplicate column headers");
        const rows: ParsedImportRow[] = [];
        for (let i = 1; i < spreadsheet.rows.length; i++) {
            const row = spreadsheet.rows[i];
            const rawData: Record<string, string> = Object.create(null);
            headers.forEach((header, j) => {
                if (!header) return;
                const cell = row[j];
                rawData[header] = header === "date" && typeof cell === "number"
                    ? normalizeDate(cell, true, spreadsheet.date1904)
                    : String(cell ?? "").trim();
            });
            if (Object.values(rawData).every(value => value === "")) continue;
            if (Object.values(rawData).includes("[UNSUPPORTED_CELL]")) rawData.amount = "";
            rows.push({ rowNumber: i + 1, rawData });
            if (rows.length > 1000) throw new AppError(400, "Maximum 1000 transactions are allowed");
        }
        if (!rows.length) throw new AppError(400, "File contains no transactions");
        return rows;
    }
    return parseFlexibleSpreadsheet(spreadsheet);
}
