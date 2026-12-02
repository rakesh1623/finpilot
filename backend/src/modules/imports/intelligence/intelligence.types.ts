
export type TransactionNature =
    | "REGULAR"
    | "TRANSFER"
    | "INVESTMENT"
    | "REFUND"
    | "DEBT_REPAYMENT"
    | "LOAN_PROCEEDS"
    | "CASH_WITHDRAWAL"
    | "UNKNOWN";

export type PaymentMethod =
    | "UPI"
    | "NEFT"
    | "IMPS"
    | "RTGS"
    | "ACH"
    | "CARD"
    | "ATM"
    | "CHEQUE"
    | "OTHER"
    | "UNKNOWN";

export type ClassificationConfidence =
    | "STRONG"
    | "TENTATIVE"
    | "UNKNOWN";

export type CashFlowType =
    | "INCOME"
    | "EXPENSE";

export interface ClassificationInput {
    narration: string;
    type: CashFlowType;
}

export interface MerchantMatch {
    merchant: string;
    categoryNames: readonly string[];
}

export interface ClassificationResult {
    nature: TransactionNature;
    merchant: string | null;
    counterparty: string | null;

    displayDescription: string;
    paymentMethod: PaymentMethod;

    categoryCandidates: readonly string[];

    confidence: ClassificationConfidence;
    reason: string;
}

export interface AvailableCategory {
    id: string;
    name: string;
    type: CashFlowType;
}
