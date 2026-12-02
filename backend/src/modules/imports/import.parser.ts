
import path from "node:path";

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
} from "./spreadsheet/spreadsheet.types.js";

import {
    parseHdfcPdf,
} from "./pdf/hdfc-pdf.parser.js";

export type {
    ParsedImportRow,
} from "./spreadsheet/spreadsheet.types.js";

export async function parseTransactionFile(
    filename: string,
    buffer: Buffer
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

    const spreadsheet = readSpreadsheet(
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

    if (
        isLegacyTemplate &&
        (
            extension === ".csv" ||
            extension === ".xlsx"
        )
    ) {
        return parseLegacyFile(
            filename,
            buffer
        );
    }

    return parseFlexibleSpreadsheet(
        spreadsheet
    );
}
