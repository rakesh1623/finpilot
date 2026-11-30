
import type {
    TransactionType,
    Pagination,
} from "@/types/api.types";

export interface Transaction {
    id: string;
    userId: string;
    categoryId: string | null;
    amount: string;
    currency: string;
    type: TransactionType;
    description: string;
    merchant: string | null;
    transactionDate: string;
    fingerprint?: string | null;
    createdAt: string;
    updatedAt: string;

    category: {
        id: string;
        name: string;
    } | null;
}

export interface TransactionsResponse {
    transactions: Transaction[];
    pagination: Pagination;
}

export interface TransactionResponse {
    transaction: Transaction;
}

export interface TransactionQuery {
    page?: number;
    limit?: number;
    search?: string;
    type?: TransactionType;
    categoryId?: string;
    from?: string;
    to?: string;
    sort?: "newest" | "oldest";
}

export interface CreateTransactionRequest {
    description: string;
    amount: string;
    type: TransactionType;
    categoryId: string | null;
    merchant: string | null;
    currency: string;
    transactionDate: string;
}

export type UpdateTransactionRequest =
    Partial<CreateTransactionRequest>;

export interface UpdateTransactionArgs {
    id: string;
    body: UpdateTransactionRequest;
}
