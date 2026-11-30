
import type {
    ReceiptReviewedData,
    PaymentMethod,
} from "./receipt.types";

import type {
    ReceiptReviewFormValues,
} from "./receipt.schema";

export function getReceiptFormDefaults(
    data: ReceiptReviewedData
): ReceiptReviewFormValues {
    return {
        amount: data.amount ?? "",
        currency: "INR",
        date: data.date?.slice(0, 10) ?? "",
        merchant: data.merchant ?? "",
        description: data.description ?? "",
        type: data.type ?? "EXPENSE",
        categoryId: data.categoryId ?? "",
    };
}

export function toReceiptReviewPayload(
    values: ReceiptReviewFormValues
): ReceiptReviewedData {
    return {
        amount: values.amount,
        currency: values.currency,
        date: values.date,
        merchant: values.merchant || null,
        description: values.description,
        type: values.type,
        categoryId: values.categoryId || null,
    };
}

export function getPaymentMethodLabel(
    method: PaymentMethod
): string {
    const labels: Record<PaymentMethod, string> = {
        UPI: "UPI",
        CARD: "Card",
        CASH: "Cash",
        BANK_TRANSFER: "Bank transfer",
        OTHER: "Other",
        UNKNOWN: "Unknown",
    };

    return labels[method] ?? "Unknown";
}
