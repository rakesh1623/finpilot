
import {
    createHmac,
} from "node:crypto";

import {
    AppError,
} from "../../../utils/AppError.js";

import type {
    AccountIdentity,
} from "./source.types.js";

export function extractHdfcAccountNumber(
    headerText: string
): string | null {
    const matches = [
        ...headerText.matchAll(
            /\bAccount\s*(?:No\.?|Number)\s*:?\s*(\d{14})(?![\d*X])/gi
        ),
    ];

    const accounts = [
        ...new Set(
            matches.map((match) => match[1])
        ),
    ];

    // Never guess between multiple accounts.
    return accounts.length === 1
        ? accounts[0]
        : null;
}

export function getAccountIdentity(
    userId: string,
    bank: string,
    accountNumber: string | null
): AccountIdentity | null {
    if (!accountNumber) {
        return null;
    }

    // This version handles the tested
    // HDFC 14-digit account format.
    if (
        bank !== "HDFC" ||
        !/^\d{14}$/.test(accountNumber)
    ) {
        return null;
    }

    const secret =
        process.env.IMPORT_SOURCE_SECRET;

    if (
        !secret ||
        !/^[a-f0-9]{64}$/i.test(secret)
    ) {
        throw new AppError(
            500,
            "Import source identity is not configured"
        );
    }

    const sourceAccountId = createHmac(
        "sha256",
        Buffer.from(secret, "hex")
    )
        .update(
            JSON.stringify([
                "bank-account-v1",
                userId,
                bank,
                accountNumber,
            ])
        )
        .digest("hex");

    return {
        sourceAccountId,
        last4: accountNumber.slice(-4),
    };
}
