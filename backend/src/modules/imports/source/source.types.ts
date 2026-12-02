import type {
    ParsedImportRow,
} from "../spreadsheet/spreadsheet.types.js";

export type DocumentType =
    | "CSV"
    | "XLS"
    | "XLSX"
    | "PDF";

export interface AccountIdentity {
    sourceAccountId: string;
    last4: string;
}

export interface DocumentReconciliation {
    status:
    | "PASSED"
    | "PARTIAL"
    | "FAILED"
    | "NOT_AVAILABLE";

    transactionCount: number;
    debitCount?: number;
    creditCount?: number;

    debitTotal?: string;
    creditTotal?: string;

    openingBalance?: string;
    closingBalance?: string;

    balanceMismatchCount?: number;

    summaryVerified: boolean;

    errors: string[];
}

export interface ParsedDocument {
    rows: ParsedImportRow[];

    documentType: DocumentType;

    sourceFormat:
    | "TRANSACTION_TEMPLATE"
    | "BANK_STATEMENT";

    bank: string | null;

    accountIdentity: AccountIdentity | null;

    fileHash: string;

    reconciliation: DocumentReconciliation | null;
}