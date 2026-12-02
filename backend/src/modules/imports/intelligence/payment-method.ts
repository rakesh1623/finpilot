
import type {
    PaymentMethod,
} from "./intelligence.types.js";

export function normalizeNarration(
    narration: string
): string {
    return narration
        .normalize("NFKC")
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, " ")
        .trim();
}

export function detectPaymentMethod(
    narration: string
): PaymentMethod {
    const text = normalizeNarration(
        narration
    );

    if (/^UPI\b/.test(text)) {
        return "UPI";
    }

    if (/^NEFT\b/.test(text)) {
        return "NEFT";
    }

    if (/^IMPS\b/.test(text)) {
        return "IMPS";
    }

    if (/^RTGS\b/.test(text)) {
        return "RTGS";
    }

    if (
        /^(ACH|NACH|ECS)\b/.test(text)
    ) {
        return "ACH";
    }

    if (
        /^(ATM|ATW)\b/.test(text)
    ) {
        return "ATM";
    }

    if (
        /^(POS|ECOM|CARD|DCARD)\b/.test(text)
    ) {
        return "CARD";
    }

    if (
        /^(CHQ|CHEQUE)\b/.test(text)
    ) {
        return "CHEQUE";
    }

    if (/^FT\b/.test(text)) {
        return "OTHER";
    }

    return "UNKNOWN";
}
