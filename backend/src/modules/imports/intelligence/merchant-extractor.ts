
import {
    normalizeNarration,
} from "./payment-method.js";

import type {
    MerchantMatch,
} from "./intelligence.types.js";

interface MerchantRule {
    aliases: readonly string[];
    merchant: string;
    categories: readonly string[];
}

const MERCHANT_RULES: MerchantRule[] = [
    {
        aliases: ["SWIGGY", "SWIGGY LIMITED"],
        merchant: "Swiggy",
        categories: ["Food", "Food & Dining"],
    },
    {
        aliases: ["ZOMATO", "ZOMATO LIMITED"],
        merchant: "Zomato",
        categories: ["Food", "Food & Dining"],
    },
    {
        aliases: ["BLINKIT", "BLINK COMMERCE"],
        merchant: "Blinkit",
        categories: ["Groceries", "Grocery", "Shopping"],
    },
    {
        aliases: ["ZEPTO", "ZEPTO LIMITED"],
        merchant: "Zepto",
        categories: ["Groceries", "Grocery", "Shopping"],
    },
    {
        aliases: ["BIGBASKET", "BIG BASKET"],
        merchant: "BigBasket",
        categories: ["Groceries", "Grocery", "Shopping"],
    },
    {
        aliases: ["DMART", "D MART", "AVENUE SUPERMARTS"],
        merchant: "DMart",
        categories: ["Groceries", "Grocery", "Shopping"],
    },
    {
        aliases: ["UBER", "UBER INDIA"],
        merchant: "Uber",
        categories: ["Transport", "Transportation"],
    },
    {
        aliases: ["OLA", "OLA CABS"],
        merchant: "Ola",
        categories: ["Transport", "Transportation"],
    },
    {
        aliases: ["RAPIDO"],
        merchant: "Rapido",
        categories: ["Transport", "Transportation"],
    },
    {
        aliases: ["AMAZON", "AMAZON SELLER SERVICES"],
        merchant: "Amazon",
        categories: ["Shopping"],
    },
    {
        aliases: ["FLIPKART"],
        merchant: "Flipkart",
        categories: ["Shopping"],
    },
    {
        aliases: ["MYNTRA"],
        merchant: "Myntra",
        categories: ["Shopping"],
    },
    {
        aliases: ["AJIO"],
        merchant: "AJIO",
        categories: ["Shopping"],
    },
    {
        aliases: ["IRCTC"],
        merchant: "IRCTC",
        categories: ["Travel", "Transport"],
    },
    {
        aliases: ["IXIGO"],
        merchant: "Ixigo",
        categories: ["Travel", "Transport"],
    },
    {
        aliases: ["MAKEMYTRIP", "MAKE MY TRIP"],
        merchant: "MakeMyTrip",
        categories: ["Travel"],
    },
    {
        aliases: ["REDBUS", "RED BUS"],
        merchant: "redBus",
        categories: ["Travel", "Transport"],
    },
    {
        aliases: ["NETFLIX"],
        merchant: "Netflix",
        categories: ["Entertainment", "Subscriptions"],
    },
    {
        aliases: ["SPOTIFY"],
        merchant: "Spotify",
        categories: ["Entertainment", "Subscriptions"],
    },
    {
        aliases: ["BOOKMYSHOW", "BOOK MY SHOW"],
        merchant: "BookMyShow",
        categories: ["Entertainment"],
    },
    {
        aliases: ["APOLLO PHARMACY", "MEDPLUS", "MED PLUS"],
        merchant: "Pharmacy",
        categories: ["Healthcare", "Health", "Medical"],
    },
    {
        aliases: ["JIO", "RELIANCE JIO"],
        merchant: "Jio",
        categories: ["Utilities", "Bills", "Recharge"],
    },
    {
        aliases: ["AIRTEL", "BHARTI AIRTEL"],
        merchant: "Airtel",
        categories: ["Utilities", "Bills", "Recharge"],
    },
];

export function extractCounterparty(
    narration: string
): string | null {
    const match = narration
        .normalize("NFKC")
        .trim()
        .match(
            /^(?:UPI|NEFT|IMPS|RTGS|POS|ECOM|CARD|ACH|NACH|ECS)[-/]\s*([^-\/]+)(?:[-/]|$)/i
        );

    if (!match) {
        return null;
    }

    const candidate = match[1]
        .trim()
        .replace(/\s+/g, " ");

    // Avoid exposing account references,
    // VPA identifiers or numeric IDs
    // as merchant/counterparty names.
    if (
        candidate.length < 2 ||
        candidate.length > 60 ||
        !/^[\p{L}][\p{L}\p{M} .&']*$/u.test(
            candidate
        )
    ) {
        return null;
    }

    return candidate;
}

export function extractMerchant(
    narration: string
): MerchantMatch | null {
    const party =
        extractCounterparty(narration);

    // Match the counterparty field rather
    // than arbitrary payment comments.
    const candidate = normalizeNarration(
        party ?? narration
    );

    for (const rule of MERCHANT_RULES) {
        const matched = rule.aliases.some(
            (alias) =>
                normalizeNarration(alias) ===
                candidate
        );

        if (matched) {
            return {
                merchant: rule.merchant,
                categoryNames: rule.categories,
            };
        }
    }

    return null;
}
