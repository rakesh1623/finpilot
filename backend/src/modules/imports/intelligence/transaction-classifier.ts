
import {
    detectPaymentMethod,
    normalizeNarration,
} from "./payment-method.js";

import {
    extractMerchant,
    extractCounterparty,
} from "./merchant-extractor.js";

import type {
    ClassificationInput,
    ClassificationResult,
    ClassificationConfidence,
    TransactionNature,
} from "./intelligence.types.js";

interface NatureRule {
    nature: TransactionNature;
    pattern: RegExp;

    direction?: "INCOME" | "EXPENSE";

    description: string;
    categories: readonly string[];

    confidence: ClassificationConfidence;
    reason: string;
}

const NATURE_RULES: NatureRule[] = [
    {
        nature: "REFUND",
        pattern: /\b(REFUND|CASHBACK|REVERSAL|REVERSED)\b/,
        direction: "INCOME",
        description: "Possible refund or reversal",
        categories: ["Refunds", "Refund"],
        confidence: "TENTATIVE",
        reason: "Credit narration indicates a refund, cashback or reversal",
    },

    {
        nature: "DEBT_REPAYMENT",
        pattern: /\b(CREDIT CARD (?:BILL|PAYMENT|REPAYMENT|SETTLEMENT|DUES)|CARD BILL PAYMENT|LOAN REPAYMENT|LOAN EMI|EMI PAYMENT)\b/,
        direction: "EXPENSE",
        description: "Debt repayment",
        categories: ["Debt Repayment", "Loan Repayment"],
        confidence: "STRONG",
        reason: "Narration explicitly mentions a card or loan repayment",
    },

    {
        nature: "INVESTMENT",
        pattern: /\b(SIP|MUTUAL FUND|MUTUAL FUNDS|NPS|DEMAT INVESTMENT|INVESTMENT PURCHASE)\b/,
        direction: "EXPENSE",
        description: "Investment contribution",
        categories: ["Investments", "Investment"],
        confidence: "STRONG",
        reason: "Outflow contains an investment-related term",
    },

    {
        nature: "INVESTMENT",
        pattern: /\b(MUTUAL FUND REDEMPTION|MF REDEMPTION|INVESTMENT REDEMPTION)\b/,
        direction: "INCOME",
        description: "Investment redemption",
        categories: ["Investments", "Investment"],
        confidence: "STRONG",
        reason: "Credit narration indicates an investment redemption",
    },

    {
        nature: "TRANSFER",
        pattern: /\b(SELF TRANSFER|TRANSFER TO SELF|TRANSFER FROM SELF|OWN ACCOUNT|INTERNAL TRANSFER)\b/,
        description: "Possible internal transfer",
        categories: ["Transfers", "Transfer"],
        confidence: "TENTATIVE",
        reason: "Narration suggests a transfer involving an owned account",
    },

    {
        nature: "LOAN_PROCEEDS",
        pattern: /\b(LOAN DISBURSEMENT|LOAN PROCEEDS|LOAN CREDIT)\b/,
        direction: "INCOME",
        description: "Possible loan proceeds",
        categories: ["Loan Proceeds", "Loans"],
        confidence: "STRONG",
        reason: "Credit narration explicitly indicates borrowing",
    },

    {
        nature: "CASH_WITHDRAWAL",
        pattern: /\b(CASH WITHDRAWAL|ATM WITHDRAWAL)\b|^(ATM|ATW)\b/,
        direction: "EXPENSE",
        description: "Cash withdrawal",
        categories: ["Cash Withdrawal", "Cash"],
        confidence: "STRONG",
        reason: "Narration indicates an ATM or cash withdrawal",
    },
];

export function classifyTransaction(
    input: ClassificationInput
): ClassificationResult {
    const text = normalizeNarration(
        input.narration
    );

    const merchantMatch =
        extractMerchant(input.narration);

    const counterparty =
        extractCounterparty(input.narration);

    const paymentMethod =
        detectPaymentMethod(input.narration);

    const base = {
        merchant:
            merchantMatch?.merchant ?? null,

        counterparty,
        paymentMethod,
    };

    // Conservative fallback.
    // Do not assume every debit is spending
    // or every credit is ordinary income.
    function unknown(
        reason: string
    ): ClassificationResult {
        return {
            ...base,

            nature: "UNKNOWN",

            displayDescription:
                paymentMethod === "UNKNOWN"
                    ? "Unclassified bank transaction"
                    : `${paymentMethod} ${input.type === "INCOME"
                        ? "credit"
                        : "debit"
                    }`,

            categoryCandidates: [],
            confidence: "UNKNOWN",
            reason,
        };
    }

    // Evaluate special financial purposes
    // before ordinary merchant spending.
    const matches = NATURE_RULES.filter(
        (rule) =>
            rule.pattern.test(text) &&
            (
                !rule.direction ||
                rule.direction === input.type
            )
    );

    const matchedNatures = new Set(
        matches.map((rule) => rule.nature)
    );

    if (matchedNatures.size > 1) {
        return unknown(
            "Multiple conflicting financial classification signals"
        );
    }

    const special = matches[0];

    if (special) {
        return {
            ...base,

            nature: special.nature,

            displayDescription:
                special.description,

            categoryCandidates:
                special.categories,

            confidence: special.confidence,
            reason: special.reason,
        };
    }

    // An explicit special-purpose signal
    // with an incompatible direction is
    // not an ordinary transaction.
    if (
        NATURE_RULES.some(
            (rule) => rule.pattern.test(text)
        )
    ) {
        return unknown(
            "Narration and cash-flow direction require review"
        );
    }

    // Additional ambiguous financial
    // movements must not be classified
    // as ordinary merchant spending.
    if (
        /\b(WALLET LOAD|WALLET TOP UP|CASH DEPOSIT|FUND TRANSFER|BALANCE TRANSFER)\b/.test(
            text
        )
    ) {
        return unknown(
            "Possible movement of funds rather than ordinary income or spending"
        );
    }

    // Explicit salary credit.
    if (
        input.type === "INCOME" &&
        /\b(SALARY|PAYROLL)\b/.test(text)
    ) {
        return {
            ...base,

            nature: "REGULAR",

            displayDescription:
                "Salary credit",

            categoryCandidates: ["Salary"],

            confidence: "STRONG",

            reason:
                "Credit narration indicates salary or payroll",
        };
    }

    // Explicit interest income.
    if (
        input.type === "INCOME" &&
        /\b(INTEREST CREDITED|SAVINGS INTEREST)\b/.test(
            text
        )
    ) {
        return {
            ...base,

            nature: "REGULAR",

            displayDescription:
                "Interest credited",

            categoryCandidates: [
                "Interest",
                "Interest Income",
                "Other Income",
            ],

            confidence: "STRONG",

            reason:
                "Narration indicates interest credited",
        };
    }

    // Recognized merchant debit.
    if (
        merchantMatch &&
        input.type === "EXPENSE"
    ) {
        return {
            ...base,

            nature: "REGULAR",

            displayDescription:
                `Payment to ${merchantMatch.merchant}`,

            categoryCandidates:
                merchantMatch.categoryNames,

            confidence: "STRONG",

            reason:
                "Recognized merchant and outgoing payment",
        };
    }

    return unknown(
        "Insufficient information to identify financial purpose"
    );
}
