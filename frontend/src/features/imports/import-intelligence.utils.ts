
const NATURE_LABELS: Record<string, string> = {
    REGULAR: "Regular transaction",
    TRANSFER: "Possible internal transfer",
    INVESTMENT: "Investment",
    REFUND: "Possible refund",
    DEBT_REPAYMENT: "Debt repayment",
    LOAN_PROCEEDS: "Loan proceeds",
    CASH_WITHDRAWAL: "Cash withdrawal",
    UNKNOWN: "Needs classification",
};

export function readImportIntelligence(
    rawData: Record<string, unknown>
) {
    function read(key: string): string {
        const value = rawData[key];

        return typeof value === "string"
            ? value.trim()
            : "";
    }

    const isBankStatement =
        read("sourceFormat") ===
        "BANK_STATEMENT";

    const nature = read("suggestedNature");

    return {
        isBankStatement,

        hasClassification:
            read("classificationVersion") !== "",

        merchant:
            read("suggestedMerchant"),

        counterparty:
            read("extractedCounterparty"),

        description:
            read("displayDescription"),

        originalNarration:
            read("sourceDescription") ||
            read("description"),

        paymentMethod:
            read("paymentMethod"),

        nature,

        natureLabel:
            NATURE_LABELS[nature] ??
            "Not classified",

        category:
            read("suggestedCategory"),

        categoryHint:
            read("categoryHint"),

        confidence:
            read("classificationConfidence"),

        reason:
            read("classificationReason"),
    };
}
