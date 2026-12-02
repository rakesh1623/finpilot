
import assert from "node:assert/strict";

import {
    getAccountIdentity,
    extractHdfcAccountNumber,
} from "../src/modules/imports/source/account-identity.js";

import {
    generateSourceFingerprint,
    generateFileHash,
} from "../src/modules/imports/source/source-fingerprint.js";

// Synthetic test secret.
// Never use this in production.
process.env.IMPORT_SOURCE_SECRET =
    "a".repeat(64);

const accountA = getAccountIdentity(
    "user-a",
    "HDFC",
    "00000000001234"
)!;

const accountB = getAccountIdentity(
    "user-a",
    "HDFC",
    "00000000005678"
)!;

const otherUser = getAccountIdentity(
    "user-b",
    "HDFC",
    "00000000001234"
)!;

assert.notEqual(
    accountA.sourceAccountId,
    accountB.sourceAccountId
);

assert.notEqual(
    accountA.sourceAccountId,
    otherUser.sourceAccountId
);

assert.equal(accountA.last4, "1234");

assert.equal(
    extractHdfcAccountNumber(
        "Account No : 00000000001234"
    ),
    "00000000001234"
);

assert.equal(
    extractHdfcAccountNumber(
        "Account No : XXXXXXXXXX1234"
    ),
    null
);

const pdfRow = {
    date: "2026-11-28",

    description:
        "UPI-BLINK IT-PAYMENT",

    amount: "213.00",

    type: "EXPENSE",

    currency: "INR",

    reference: "000012345678",

    balance: "1,250.00",

    sourceBank: "HDFC",
};

const excelRow = {
    ...pdfRow,

    description:
        "UPI-BLINKIT-PAYMENT",

    reference: "12345678",

    balance: "1250",

    merchant: "Blinkit",
};

const pdfFingerprint =
    generateSourceFingerprint(
        accountA.sourceAccountId,
        pdfRow
    );

const excelFingerprint =
    generateSourceFingerprint(
        accountA.sourceAccountId,
        excelRow
    );

assert.ok(pdfFingerprint);

// Same source transaction,
// despite description and formatting changes.
assert.equal(
    pdfFingerprint,
    excelFingerprint
);

// Different originating account.
assert.notEqual(
    pdfFingerprint,
    generateSourceFingerprint(
        accountB.sourceAccountId,
        pdfRow
    )
);

// Different user.
assert.notEqual(
    pdfFingerprint,
    generateSourceFingerprint(
        otherUser.sourceAccountId,
        pdfRow
    )
);

// Different original amount.
assert.notEqual(
    pdfFingerprint,
    generateSourceFingerprint(
        accountA.sourceAccountId,
        {
            ...pdfRow,
            amount: "214.00",
        }
    )
);

// Different running balance.
assert.notEqual(
    pdfFingerprint,
    generateSourceFingerprint(
        accountA.sourceAccountId,
        {
            ...pdfRow,
            balance: "1037.00",
        }
    )
);

// Missing reference.
assert.equal(
    generateSourceFingerprint(
        accountA.sourceAccountId,
        {
            ...pdfRow,
            reference: "",
        }
    ),
    null
);

// Missing account identity.
assert.equal(
    generateSourceFingerprint(
        null,
        pdfRow
    ),
    null
);

// Editable fields do not affect identity.
assert.equal(
    pdfFingerprint,
    generateSourceFingerprint(
        accountA.sourceAccountId,
        {
            ...pdfRow,

            description:
                "Reviewed grocery payment",

            merchant: "Blinkit",

            category: "Groceries",
        }
    )
);

// Identical document bytes.
assert.equal(
    generateFileHash(Buffer.from("document-a")),
    generateFileHash(Buffer.from("document-a"))
);

// Different document bytes.
assert.notEqual(
    generateFileHash(Buffer.from("document-a")),
    generateFileHash(Buffer.from("document-b"))
);

console.log(
    "All 15 source identity and fingerprint checks passed."
);
