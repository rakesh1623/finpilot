
import {
    classifyTransaction,
} from "./transaction-classifier.js";

import type {
    AvailableCategory,
    CashFlowType,
} from "./intelligence.types.js";

function normalizeCategoryName(
    name: string
): string {
    return name
        .normalize("NFKC")
        .trim()
        .replace(/\s+/g, " ")
        .toLowerCase();
}

export function resolveSuggestedCategory(
    candidates: readonly string[],
    type: CashFlowType,
    categories: AvailableCategory[]
): AvailableCategory | null {
    for (const candidate of candidates) {
        const matches = categories.filter(
            (category) =>
                category.type === type &&
                normalizeCategoryName(
                    category.name
                ) ===
                normalizeCategoryName(
                    candidate
                )
        );

        if (matches.length === 1) {
            return matches[0];
        }

        // Do not choose arbitrarily between
        // multiple matching categories.
        if (matches.length > 1) {
            return null;
        }
    }

    return null;
}

export function enrichImportRow(
    rawData: Record<string, string>,
    type: CashFlowType,
    categories: AvailableCategory[]
): Record<string, string> {

    // Preserve the behavior of ordinary
    // CSV and Excel transaction templates.
    if (
        rawData.sourceFormat !==
        "BANK_STATEMENT"
    ) {
        return rawData;
    }

    const narration =
        rawData.description ?? "";

    const classification =
        classifyTransaction({
            narration,
            type,
        });

    const suggestedCategory =
        resolveSuggestedCategory(
            classification.categoryCandidates,
            type,
            categories
        );

    return {
        ...rawData,

        // Versioned classification metadata.
        classificationVersion: "1",

        classificationSource: "RULE_BASED",

        classificationStatus:
            "REVIEW_REQUIRED",

        suggestedNature:
            classification.nature,

        suggestedMerchant:
            classification.merchant ?? "",

        extractedCounterparty:
            classification.counterparty ?? "",

        displayDescription:
            classification.displayDescription,

        paymentMethod:
            classification.paymentMethod,

        suggestedCategory:
            suggestedCategory?.name ?? "",

        suggestedCategoryId:
            suggestedCategory?.id ?? "",

        categoryHint:
            classification.categoryCandidates[0] ??
            "",

        classificationConfidence:
            classification.confidence,

        classificationReason:
            classification.reason,

        // Continue enforcing our existing
        // bank-statement confirmation guard.
        statementReviewRequired: "true",
    };
}
