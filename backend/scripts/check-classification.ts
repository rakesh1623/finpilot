
import assert from "node:assert/strict";

import {
    classifyTransaction,
} from "../src/modules/imports/intelligence/transaction-classifier.js";

import {
    enrichImportRow,
    resolveSuggestedCategory,
} from "../src/modules/imports/intelligence/transaction-enrichment.js";

import type {
    CashFlowType,
    TransactionNature,
    AvailableCategory,
} from "../src/modules/imports/intelligence/intelligence.types.js";

interface TestCase {
    narration: string;
    type: CashFlowType;
    expected: TransactionNature;
    merchant?: string;
}

const testCases: TestCase[] = [
    {
        narration: "UPI-SWIGGY-XXXX-PAYMENT",
        type: "EXPENSE",
        expected: "REGULAR",
        merchant: "Swiggy",
    },
    {
        narration: "UPI-BLINKIT-XXXX-PAYMENT",
        type: "EXPENSE",
        expected: "REGULAR",
        merchant: "Blinkit",
    },
    {
        narration: "UPI-UBER-XXXX-PAYMENT",
        type: "EXPENSE",
        expected: "REGULAR",
        merchant: "Uber",
    },
    {
        narration: "UPI-AMAZON-XXXX-PAYMENT",
        type: "EXPENSE",
        expected: "REGULAR",
        merchant: "Amazon",
    },
    {
        narration: "NEFT-MONTHLY SALARY",
        type: "INCOME",
        expected: "REGULAR",
    },
    {
        narration: "SAVINGS INTEREST CREDITED",
        type: "INCOME",
        expected: "REGULAR",
    },
    {
        narration: "ACH-MUTUAL FUND-SIP",
        type: "EXPENSE",
        expected: "INVESTMENT",
    },
    {
        narration: "NEFT-MUTUAL FUND REDEMPTION",
        type: "INCOME",
        expected: "INVESTMENT",
    },
    {
        narration: "CREDIT CARD BILL PAYMENT",
        type: "EXPENSE",
        expected: "DEBT_REPAYMENT",
    },
    {
        narration: "ACH-LOAN EMI",
        type: "EXPENSE",
        expected: "DEBT_REPAYMENT",
    },
    {
        narration: "UPI-AMAZON-XXXX-REFUND",
        type: "INCOME",
        expected: "REFUND",
        merchant: "Amazon",
    },
    {
        narration: "IMPS-SELF TRANSFER",
        type: "EXPENSE",
        expected: "TRANSFER",
    },
    {
        narration: "NEFT-TRANSFER FROM SELF",
        type: "INCOME",
        expected: "TRANSFER",
    },
    {
        narration: "NEFT-LOAN DISBURSEMENT",
        type: "INCOME",
        expected: "LOAN_PROCEEDS",
    },
    {
        narration: "ATM-CASH WITHDRAWAL",
        type: "EXPENSE",
        expected: "CASH_WITHDRAWAL",
    },
    {
        narration: "UPI-UNKNOWN PERSON-XXXX",
        type: "EXPENSE",
        expected: "UNKNOWN",
    },
    {
        narration: "NEFT-FUND TRANSFER",
        type: "INCOME",
        expected: "UNKNOWN",
    },
    {
        narration: "UPI-RAHUL-XXXX-SWIGGY BILL SPLIT",
        type: "EXPENSE",
        expected: "UNKNOWN",
    },
    {
        narration: "UPI-SWIGGY-XXXX-REFUND",
        type: "EXPENSE",
        expected: "UNKNOWN",
    },
    {
        narration: "NEFT-SELF TRANSFER-LOAN DISBURSEMENT",
        type: "INCOME",
        expected: "UNKNOWN",
    },
];

for (const test of testCases) {
    const result = classifyTransaction({
        narration: test.narration,
        type: test.type,
    });

    assert.equal(
        result.nature,
        test.expected,
        `Classification failed: ${test.narration}`
    );

    if (test.merchant) {
        assert.equal(
            result.merchant,
            test.merchant
        );
    }

    console.log(
        `PASS: ${test.narration} => ${result.nature}`
    );
}

const categories: AvailableCategory[] = [
    {
        id: "food-category",
        name: "Food",
        type: "EXPENSE",
    },
    {
        id: "shopping-category",
        name: "Shopping",
        type: "EXPENSE",
    },
    {
        id: "salary-category",
        name: "Salary",
        type: "INCOME",
    },
];

// Category fallback.
assert.equal(
    resolveSuggestedCategory(
        ["Groceries", "Shopping"],
        "EXPENSE",
        categories
    )?.name,
    "Shopping"
);

// Reject incompatible category type.
assert.equal(
    resolveSuggestedCategory(
        ["Salary"],
        "EXPENSE",
        categories
    ),
    null
);

// Unknown category must remain unassigned.
assert.equal(
    resolveSuggestedCategory(
        ["Investments"],
        "EXPENSE",
        categories
    ),
    null
);

const bankRow = {
    sourceFormat: "BANK_STATEMENT",
    description: "UPI-BLINKIT-XXXX-PAYMENT",
    date: "2026-11-28",
    amount: "213.00",
    type: "EXPENSE",
    currency: "INR",
};

const enriched = enrichImportRow(
    bankRow,
    "EXPENSE",
    categories
);

assert.equal(
    enriched.suggestedMerchant,
    "Blinkit"
);

assert.equal(
    enriched.suggestedCategory,
    "Shopping"
);

assert.equal(
    enriched.description,
    bankRow.description
);

assert.equal(
    enriched.amount,
    bankRow.amount
);

assert.equal(
    enriched.statementReviewRequired,
    "true"
);

assert.equal(
    enriched.classificationStatus,
    "REVIEW_REQUIRED"
);

// Existing transaction template must
// remain unchanged.
const standardRow = {
    description: "Food delivery",
    date: "2026-11-28",
    amount: "450.00",
    type: "EXPENSE",
};

assert.deepEqual(
    enrichImportRow(
        standardRow,
        "EXPENSE",
        categories
    ),
    standardRow
);

console.log(
    `\nAll ${testCases.length} classification cases passed.`
);

console.log(
    "Category resolution and enrichment checks passed."
);
