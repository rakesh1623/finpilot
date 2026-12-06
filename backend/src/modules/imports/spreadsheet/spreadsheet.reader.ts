import { validateImportSignature, validateXlsxArchive } from "../../../utils/upload-policy.js";

import path from "node:path";

import { parse } from "csv-parse/sync";

import {
    read,
    utils,
} from "xlsx";

import { AppError } from "../../../utils/AppError.js";

import type {
    SpreadsheetCell,
    SpreadsheetData,
} from "./spreadsheet.types.js";

const MAX_FILE_SIZE = 5 * 1024 * 1024;

const MAX_SPREADSHEET_ROWS = 1200;

const MAX_COLUMNS = 30;

function validateDimensions(
    rows: SpreadsheetCell[][]
) {
    if (rows.length > MAX_SPREADSHEET_ROWS) {
        throw new AppError(
            400,
            "Spreadsheet contains too many rows"
        );
    }

    if (
        rows.some(
            (row) => row.length > MAX_COLUMNS
        )
    ) {
        throw new AppError(
            400,
            "Spreadsheet contains too many columns"
        );
    }
}

function readCsv(
    buffer: Buffer
): SpreadsheetData {
    validateImportSignature(".csv", buffer);
    let rows: SpreadsheetCell[][];
    let count = 0;

    try {
        rows = parse(buffer, {
            bom: true,
            trim: true,
            skip_empty_lines: false,
            relax_column_count: true,
            max_record_size: 16384,
            on_record: (row: string[]) => {
                if (++count > MAX_SPREADSHEET_ROWS || row.length > MAX_COLUMNS) {
                    throw new AppError(400, "Spreadsheet exceeds supported dimensions");
                }
                return row;
            },
        });
    } catch (error) {
        if (error instanceof AppError) throw error;
        throw new AppError(
            400,
            "Unable to read the CSV file"
        );
    }

    validateDimensions(rows);

    return {
        rows,
        isExcel: false,
        date1904: false,
    };
}

function readExcel(
    extension: string,
    buffer: Buffer
): SpreadsheetData {
    validateImportSignature(extension, buffer);
    if (extension === ".xlsx") validateXlsxArchive(buffer);

    try {
        const workbook = read(buffer, {
            type: "buffer",
            cellDates: false,
            cellFormula: true,
            sheetRows:
                MAX_SPREADSHEET_ROWS + 1,
            sheets: 0,
        });

        const firstSheet =
            workbook.SheetNames[0];

        if (!firstSheet) {
            throw new AppError(
                400,
                "Workbook has no worksheets"
            );
        }

        const sheet =
            workbook.Sheets[firstSheet];

        const reference =
            sheet?.["!fullref"] ??
            sheet?.["!ref"];

        if (
            typeof reference !== "string"
        ) {
            throw new AppError(
                400,
                "Worksheet is empty"
            );
        }

        const range =
            utils.decode_range(reference);

        if (
            range.e.r + 1 >
            MAX_SPREADSHEET_ROWS ||
            range.e.c + 1 >
            MAX_COLUMNS
        ) {
            throw new AppError(
                400,
                "Worksheet exceeds supported dimensions"
            );
        }

        const rows: SpreadsheetCell[][] = [];

        // Start at row 0 to preserve the original
        // Excel row numbers.
        for (
            let r = 0;
            r <= range.e.r;
            r++
        ) {
            const row: SpreadsheetCell[] = [];

            for (
                let c = 0;
                c <= range.e.c;
                c++
            ) {
                const address =
                    utils.encode_cell({
                        r,
                        c,
                    });

                const cell = sheet[address];

                if (!cell) {
                    row.push(null);
                    continue;
                }

                // Reject formulas in mapped
                // transaction fields later.
                if (typeof cell.f === "string" || "F" in cell || cell.t === "e") {
                    row.push(
                        "[UNSUPPORTED_CELL]"
                    );
                    continue;
                }

                const value: unknown = cell.v;

                if (
                    typeof value === "string" ||
                    typeof value === "number" ||
                    typeof value === "boolean"
                ) {
                    if (typeof value === "string" && value.length > 16384) throw new AppError(400, "Spreadsheet cell exceeds supported length");
                    row.push(value);
                } else {
                    row.push(null);
                }
            }

            rows.push(row);
        }

        validateDimensions(rows);

        return {
            rows,
            isExcel: true,
            date1904:
                workbook.Workbook?.WBProps
                    ?.date1904 === true,
        };
    } catch (error) {
        if (error instanceof AppError) {
            throw error;
        }

        throw new AppError(
            400,
            "Unable to read the Excel workbook. It may be corrupted, encrypted or unsupported."
        );
    }
}

export function readSpreadsheet(
    filename: string,
    buffer: Buffer
): SpreadsheetData {
    if (
        buffer.length === 0 ||
        buffer.length > MAX_FILE_SIZE
    ) {
        throw new AppError(
            400,
            "Invalid spreadsheet file size"
        );
    }

    const extension = path
        .extname(filename)
        .toLowerCase();

    switch (extension) {
        case ".csv":
            return readCsv(buffer);

        case ".xls":
        case ".xlsx":
            return readExcel(
                extension,
                buffer
            );

        default:
            throw new AppError(
                400,
                "Unsupported spreadsheet format"
            );
    }
}
