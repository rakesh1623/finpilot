
import type {
    Pagination,
    TransactionType,
} from "@/types/api.types";

export type ImportBatchStatus =
    | "PROCESSING"
    | "REVIEW"
    | "COMPLETED"
    | "FAILED";

export type ImportRowStatus =
    | "PENDING"
    | "IMPORTED"
    | "DUPLICATE"
    | "REJECTED";

export interface ImportBatch {
    id: string;
    userId?: string;
    filename: string;
    status: ImportBatchStatus;
    totalRows: number;
    importedRows: number;
    createdAt: string;
}

export interface NormalizedImportRow {
    date: string;
    description: string;
    amount: string;
    type: TransactionType;
    merchant: string | null;
    category: string | null;
    categoryId: string | null;
    currency: string;
}

export interface ImportRow {
    id: string;
    importBatchId: string;
    rowNumber: number;
    transactionId: string | null;
    rawData: Record<string, unknown>;
    normalizedData: Partial<NormalizedImportRow> | null;
    fingerprint: string;
    status: ImportRowStatus;
    errorMessage: string | null;
}

export interface ImportSummary {
    totalRows: number;
    readyToImport: number;
    duplicates: number;
    rejected: number;
    imported: number;
}

export interface ImportHistoryResponse {
    imports: ImportBatch[];
    pagination: Pagination;
}

export interface ImportPreviewResponse {
    batch: ImportBatch;
    summary: ImportSummary;
    rows: ImportRow[];
    pagination: Pagination;
}

export interface UploadImportResponse {
    batch: ImportBatch;
    summary: ImportSummary;
}

export interface ConfirmImportResponse {
    batch: ImportBatch;
    summary?: ImportSummary;
}

export interface ImportHistoryQuery {
    page: number;
    limit: number;
}

export interface ImportPreviewQuery {
    id: string;
    page: number;
    limit: number;
    status?: ImportRowStatus;
}
