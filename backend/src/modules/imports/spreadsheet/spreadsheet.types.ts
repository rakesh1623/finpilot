
export type SpreadsheetCell =
    | string
    | number
    | boolean
    | null;

export interface SpreadsheetData {
    rows: SpreadsheetCell[][];
    isExcel: boolean;
    date1904: boolean;
}

export type ColumnField =
    | "date"
    | "description"
    | "amount"
    | "type"
    | "debit"
    | "credit"
    | "merchant"
    | "category"
    | "currency"
    | "reference"
    | "valueDate"
    | "balance";

export type ColumnMapping = Partial<
    Record<ColumnField, number>
>;

export type SpreadsheetFormat =
    | "TRANSACTION_TEMPLATE"
    | "BANK_STATEMENT";

export interface DetectedHeader {
    rowIndex: number;
    mapping: ColumnMapping;
    format: SpreadsheetFormat;
    bank: "HDFC" | null;
}

export interface ParsedImportRow {
    rowNumber: number;
    rawData: Record<string, string>;
}
