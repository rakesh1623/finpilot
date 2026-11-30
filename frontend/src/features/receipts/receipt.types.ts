
import type {
    Pagination,
    TransactionType,
} from "@/types/api.types";

export type ReceiptStatus =
    | "REVIEW"
    | "COMPLETED";

export type PaymentMethod =
    | "UPI"
    | "CARD"
    | "CASH"
    | "BANK_TRANSFER"
    | "OTHER"
    | "UNKNOWN";

export interface ReceiptExtractedData {
    isTransactionReceipt: boolean;
    amount: string | null;
    currency: string | null;
    date: string | null;
    merchant: string | null;
    description: string | null;
    type: TransactionType | null;
    suggestedCategory: string | null;
    paymentMethod: PaymentMethod;
    referenceNumber: string | null;
    warnings: string[];
}

export interface ReceiptReviewedData {
    amount: string | null;
    currency: string | null;
    date: string | null;
    merchant: string | null;
    description: string | null;
    type: TransactionType | null;
    categoryId: string | null;
}

export interface ReceiptScan {
    id: string;
    userId?: string;
    transactionId: string | null;
    filename: string;
    imageHash?: string;
    status: ReceiptStatus;
    extractedData: ReceiptExtractedData;
    reviewedData: ReceiptReviewedData;
    fingerprint: string | null;
    duplicateDetected: boolean;
    duplicateTransactionId: string | null;
    createdAt: string;
    updatedAt: string;
}

export interface ReceiptResponse {
    receipt: ReceiptScan;
}

export interface ScanReceiptResponse
    extends ReceiptResponse {
    alreadyScanned: boolean;
}

export interface ReceiptHistoryResponse {
    receipts: ReceiptScan[];
    pagination: Pagination;
}

export interface ReceiptHistoryQuery {
    page: number;
    limit: number;
    status?: ReceiptStatus;
}

export interface UpdateReceiptRequest {
    id: string;
    data: Partial<ReceiptReviewedData>;
}
