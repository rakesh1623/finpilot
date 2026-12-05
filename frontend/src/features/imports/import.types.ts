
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
    | "REJECTED"
    | "EXCLUDED";

export interface ImportBatch {
    id: string;
    userId?: string;
    filename: string;
    status: ImportBatchStatus;
    totalRows: number;
    importedRows: number;
    excludedRows: number;
    duplicateRows: number;
    rejectedRows: number;
    completedAt: string | null;
    createdAt: string;

    documentType?: "CSV" | "XLS" | "XLSX" | "PDF" | null;

    sourceFormat?:
    | "TRANSACTION_TEMPLATE"
    | "BANK_STATEMENT";

    sourceBank?: string | null;

    sourceAccountLast4?: string | null;

    reconciliation?: ImportReconciliation | null;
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

    suggestedNature?: TransactionNature | null;

    reviewStatus?: ImportReviewStatus;

    duplicateMatch?: ImportDuplicateMatch;

    reviewedData?: Record<string, unknown> | null;

    reviewedAt?: string | null;
}

export interface ImportSummary {
    totalRows: number;
    readyToImport: number;
    duplicates: number;
    rejected: number;
    imported: number;
    excluded?: number;
}

export interface ImportHistorySummary {
    approved: number;
    pending: number;
    imported: number;
    excluded: number;
    duplicates: number;
    rejected: number;
    progressPercentage: number | null;
}

export interface ImportHistoryItem extends ImportBatch {
    historySummary: ImportHistorySummary;
}

export interface ImportHistoryResponse {
    imports: ImportHistoryItem[];
    pagination: Pagination;
}

export interface ImportPreviewResponse {
    batch: ImportBatch;
    summary: ImportSummary;
    rows: ImportRow[];
    pagination: Pagination;
    statementReviewRequired: boolean;

    reviewSummary?: ImportReviewSummary;
}

export interface UploadImportResponse {
    batch: ImportBatch;
    summary: ImportSummary;
}

export interface ConfirmImportResponse {
    batch: ImportBatch;
    importedRows: number;
    alreadyCompleted: boolean;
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

export type TransactionNature =
    | "REGULAR"
    | "TRANSFER"
    | "INVESTMENT"
    | "REFUND"
    | "DEBT_REPAYMENT"
    | "LOAN_PROCEEDS"
    | "CASH_WITHDRAWAL"
    | "UNKNOWN";

export type ImportReviewStatus =
    | "NOT_REQUIRED"
    | "PENDING"
    | "APPROVED"
    | "EXCLUDED";

export type ImportDuplicateMatch =
    | "NONE"
    | "EXACT"
    | "POSSIBLE";

export interface ImportReconciliation {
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

export interface ImportReviewSummary {
    pendingReview: number;
    approvedRows: number;
    excludedRows: number;
    possibleDuplicates: number;
    exactDuplicates: number;
}

export type ReviewPaymentMethod =
    | "UPI"
    | "NEFT"
    | "IMPS"
    | "RTGS"
    | "ACH"
    | "CARD"
    | "ATM"
    | "CHEQUE"
    | "CASH"
    | "BANK_TRANSFER"
    | "OTHER"
    | "UNKNOWN";

export type DuplicateResolution =
    | "UNRESOLVED"
    | "KEEP"
    | "EXCLUDE";

export interface ReviewEffectiveData {
    description: string;
    merchant: string | null;
    categoryId: string | null;
    nature: TransactionNature;
    paymentMethod: ReviewPaymentMethod;
}

export interface TransactionReviewRow {
    id: string;
    rowNumber: number;

    status: ImportRowStatus;

    reviewStatus: ImportReviewStatus;

    duplicateMatch: ImportDuplicateMatch;
    duplicateResolution: DuplicateResolution;

    reviewVersion: number;
    reviewedAt: string | null;

    suggestedNature: TransactionNature | null;

    amount: string | null;
    currency: string;
    type: "INCOME" | "EXPENSE" | null;
    date: string | null;

    originalNarration: string;
    effectiveData: ReviewEffectiveData;

    errorMessage: string | null;
}

export interface TransactionReviewSummary {
    totalRows: number;
    reviewableRows: number;
    reviewedRows: number;

    pending: number;
    approved: number;
    excluded: number;
    rejected: number;
    exactDuplicates: number;
    possibleDuplicates: number;
    unresolvedDuplicates: number;
    imported: number;

    progressPercentage: number;
    reviewComplete: boolean;
    readyForConfirmation: boolean;

    confirmationPolicy: {
        allowed: boolean;
        blockReason: string | null;
        warning: string | null;
    };

}

export interface ReviewFilters {
    batchId: string;
    page: number;
    limit: number;

    reviewStatus?:
    | "PENDING"
    | "APPROVED"
    | "EXCLUDED";

    nature?: TransactionNature;

    duplicateMatch?: ImportDuplicateMatch;

    search?: string;
}

export interface ReviewListResponse {
    batch: {
        id: string;
        status: ImportBatchStatus;
        sourceBank: string | null;
        sourceAccountLast4: string | null;
    };

    summary: TransactionReviewSummary;
    rows: TransactionReviewRow[];

    pagination: {
        page: number;
        limit: number;
        total: number;
        totalPages: number;
    };
}

export interface UpdateReviewRequest {
    batchId: string;
    rowId: string;

    action:
    | "SAVE"
    | "APPROVE"
    | "EXCLUDE"
    | "RESET";

    expectedVersion: number;

    changes?: Partial<ReviewEffectiveData>;

    duplicateResolution?: "KEEP" | "EXCLUDE";
}

export interface BulkReviewRequest {
    batchId: string;

    action:
    | "APPROVE"
    | "EXCLUDE"
    | "RESET";

    rows: {
        rowId: string;
        expectedVersion: number;
    }[];
}

export interface UpdateReviewResponse {
    row: TransactionReviewRow;
    summary: TransactionReviewSummary;
}

export interface BulkReviewResponse {
    action: string;
    updatedCount: number;
    rows: TransactionReviewRow[];
    summary: TransactionReviewSummary;
}