
import {
    createHash,
} from "node:crypto";

import {
    normalizeAmount,
} from "../spreadsheet/spreadsheet.normalizer.js";

import {
    toPaise,
    formatPaise,
} from "../reconciliation/balance-reconciliation.js";

export function generateFileHash(
    buffer: Buffer
): string {
    return createHash("sha256")
        .update(buffer)
        .digest("hex");
}

export function normalizeBankReference(
    reference: string
): string | null {
    const value = reference
        .normalize("NFKC")
        .trim()
        .toUpperCase();

    if (
        !/^[A-Z0-9]{4,40}$/.test(value) ||
        /^0+$/.test(value) ||
        ["NA", "NONE", "NULL", "UNKNOWN"]
            .includes(value)
    ) {
        return null;
    }

    // Excel may omit leading zero padding
    // from numeric bank references.
    if (/^\d+$/.test(value)) {
        return value.replace(/^0+/, "");
    }

    return value;
}

export function generateSourceFingerprint(
    sourceAccountId: string | null,
    rawData: Record<string, string>
): string | null {
    if (
        !sourceAccountId ||
        rawData.sourceBank !== "HDFC" ||
        rawData.currency !== "INR"
    ) {
        return null;
    }

    const reference = normalizeBankReference(
        rawData.reference ?? ""
    );

    const amount = normalizeAmount(
        rawData.amount ?? ""
    );

    if (
        !reference ||
        !amount ||
        amount === "0.00" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(
            rawData.date ?? ""
        ) ||
        (
            rawData.type !== "INCOME" &&
            rawData.type !== "EXPENSE"
        ) ||
        !rawData.balance?.trim()
    ) {
        return null;
    }

    let balance: string;

    try {
        balance = formatPaise(
            toPaise(rawData.balance)
        );
    } catch {
        return null;
    }

    return createHash("sha256")
        .update(
            JSON.stringify([
                "hdfc-transaction-v1",
                sourceAccountId,
                reference,
                rawData.date,
                amount,
                rawData.type,
                rawData.currency,
                balance,
            ])
        )
        .digest("hex");
}
