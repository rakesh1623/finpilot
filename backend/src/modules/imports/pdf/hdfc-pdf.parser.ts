
import {
    AppError,
} from "../../../utils/AppError.js";

import {
    readPdf,
    getLineText,
} from "./pdf.reader.js";

import {
    normalizeHeader,
} from "../spreadsheet/spreadsheet.columns.js";

import {
    normalizeDate,
    normalizeAmount,
    normalizeDescription,
    isEmptyAmount,
} from "../spreadsheet/spreadsheet.normalizer.js";

import {
    reconcileStatement,
    toPaise,
    formatPaise,
} from "../reconciliation/balance-reconciliation.js";

import type {
    PdfLine,
    PdfPage,
    StatementSummary,
    BankStatementTransaction,
    ReconciliationResult,
} from "./pdf.types.js";

import type {
    ParsedImportRow,
} from "../spreadsheet/spreadsheet.types.js";

import {
    extractHdfcAccountNumber,
} from "../source/account-identity.js";

const MAX_TRANSACTIONS = 1000;

const COLUMN_BOUNDARIES = [
    65,
    280,
    355,
    400,
    480,
    555,
];

const DATE_PATTERN =
    /^\d{2}\/\d{2}\/\d{2}$/;

function getColumnIndex(
    x: number
): number {
    const index =
        COLUMN_BOUNDARIES.findIndex(
            (boundary) => x < boundary
        );

    return index === -1
        ? COLUMN_BOUNDARIES.length
        : index;
}

function splitLineIntoColumns(
    line: PdfLine
): string[] {
    const columns: string[][] =
        Array.from(
            { length: 7 },
            () => []
        );

    for (const item of line.items) {
        const column =
            getColumnIndex(item.x);

        // Some extraction engines may
        // combine the date and narration
        // into one text item.
        if (column === 0) {
            const match =
                item.text.match(
                    /^(\d{2}\/\d{2}\/\d{2})(.*)$/
                );

            if (match) {
                columns[0].push(
                    match[1]
                );

                const narration =
                    match[2].trim();

                if (narration) {
                    columns[1].push(
                        narration
                    );
                }

                continue;
            }
        }

        columns[column].push(
            item.text
        );
    }

    return columns.map(
        (column) =>
            column.join(" ").trim()
    );
}

function isTransactionHeader(
    line: PdfLine
): boolean {
    const text = normalizeHeader(
        getLineText(line)
    );

    const requiredLabels = [
        "date",
        "narration",
        "chq ref no",
        "value dt",
        "withdrawal amt",
        "deposit amt",
        "closing balance",
    ];

    return requiredLabels.every(
        (label) =>
            text.includes(label)
    );
}

function isStatementSummary(
    line: PdfLine
): boolean {
    return normalizeHeader(
        getLineText(line)
    ).startsWith(
        "statement summary"
    );
}

function validatePageLayout(
    page: PdfPage
) {
    if (
        Math.abs(page.width - 638) > 1 ||
        Math.abs(page.height - 842) > 1
    ) {
        throw new AppError(
            422,
            "Unsupported HDFC PDF page layout"
        );
    }
}

function readStatementSummary(
    lines: PdfLine[],
    summaryIndex: number
): StatementSummary {
    const headerLine =
        lines[summaryIndex + 1];

    const valuesLine =
        lines[summaryIndex + 2];

    if (!headerLine || !valuesLine) {
        throw new AppError(
            422,
            "Incomplete statement summary"
        );
    }

    const headerText =
        normalizeHeader(
            getLineText(headerLine)
        );

    const required = [
        "opening balance",
        "dr count",
        "cr count",
        "debits",
        "credits",
        "closing bal",
    ];

    if (
        !required.every(
            (label) =>
                headerText.includes(label)
        )
    ) {
        throw new AppError(
            422,
            "Unsupported statement summary layout"
        );
    }

    const values =
        getLineText(valuesLine)
            .split(/\s+/)
            .filter(Boolean);

    if (values.length !== 6) {
        throw new AppError(
            422,
            "Unable to read statement summary values"
        );
    }

    const [
        openingBalance,
        rawDebitCount,
        rawCreditCount,
        debitTotal,
        creditTotal,
        closingBalance,
    ] = values;

    if (
        !/^\d+$/.test(rawDebitCount) ||
        !/^\d+$/.test(rawCreditCount)
    ) {
        throw new AppError(
            422,
            "Invalid statement transaction counts"
        );
    }

    const debitCount =
        Number(rawDebitCount);

    const creditCount =
        Number(rawCreditCount);

    if (
        !Number.isSafeInteger(
            debitCount
        ) ||
        !Number.isSafeInteger(
            creditCount
        ) ||
        debitCount + creditCount >
        MAX_TRANSACTIONS
    ) {
        throw new AppError(
            422,
            "Invalid statement transaction counts"
        );
    }

    return {
        openingBalance,
        closingBalance,
        debitCount,
        creditCount,
        debitTotal,
        creditTotal,
    };
}

function normalizeStatementAmount(
    value: string
): string {
    if (isEmptyAmount(value)) {
        return "0.00";
    }

    const normalized =
        normalizeAmount(value);

    if (!normalized) {
        throw new AppError(
            422,
            "Invalid withdrawal or deposit amount in PDF"
        );
    }

    return normalized;
}

function createTransaction(
    columns: string[],
    pageNumber: number
): BankStatementTransaction {
    const [
        rawDate,
        narration,
        reference,
        rawValueDate,
        rawDebit,
        rawCredit,
        rawBalance,
    ] = columns;

    const date = normalizeDate(
        rawDate
    );

    const valueDate =
        normalizeDate(
            rawValueDate
        );

    if (
        !date ||
        !valueDate ||
        !rawBalance
    ) {
        throw new AppError(
            422,
            `Incomplete financial transaction on PDF page ${pageNumber}`
        );
    }

    const debit =
        normalizeStatementAmount(
            rawDebit
        );

    const credit =
        normalizeStatementAmount(
            rawCredit
        );

    const hasDebit =
        toPaise(debit) > 0n;

    const hasCredit =
        toPaise(credit) > 0n;

    if (hasDebit === hasCredit) {
        throw new AppError(
            422,
            `Ambiguous transaction amount on PDF page ${pageNumber}`
        );
    }

    return {
        date,

        narration: "",

        narrationLines:
            narration
                ? [narration]
                : [],

        reference,
        valueDate,
        debit,
        credit,

        balance:
            formatPaise(
                toPaise(rawBalance)
            ),

        sourcePage: pageNumber,

        sourceEndPage: pageNumber,
    };
}

function toImportRow(
    transaction: BankStatementTransaction,
    index: number
): ParsedImportRow {
    const isDebit =
        toPaise(transaction.debit) > 0n;

    return {
        rowNumber: index + 1,

        rawData: {
            date: transaction.date,

            description:
                transaction.narration,

            amount: isDebit
                ? transaction.debit
                : transaction.credit,

            type: isDebit
                ? "EXPENSE"
                : "INCOME",

            merchant: "",
            category: "",
            currency: "INR",

            sourceDate:
                transaction.date,

            sourceDescription:
                transaction.narrationLines
                    .join("\n"),

            sourceFormat:
                "BANK_STATEMENT",

            sourceDocumentType: "PDF",

            sourceBank: "HDFC",

            sourcePage: String(
                transaction.sourcePage
            ),

            sourceEndPage: String(
                transaction.sourceEndPage
            ),

            reference:
                transaction.reference,

            debit:
                transaction.debit,

            credit:
                transaction.credit,

            balance:
                transaction.balance,

            valueDate:
                transaction.valueDate,

            reconciliationStatus:
                "PASSED",

            statementReviewRequired:
                "true",
        },
    };
}

interface HdfcPdfParseResult {
    rows: ParsedImportRow[];

    reconciliation:
    ReconciliationResult;

    accountNumber: string | null;
}

export async function parseHdfcPdf(
    buffer: Buffer
): Promise<HdfcPdfParseResult> {
    const pages = await readPdf(
        buffer
    );

    const firstPage = pages[0];

    const firstHeader =
        firstPage.lines.find(
            isTransactionHeader
        );

    if (!firstHeader) {
        throw new AppError(
            422,
            "Unsupported PDF statement. Currently, only supported HDFC bank statement layouts can be parsed."
        );
    }

    const accountHeaderText = firstPage.lines
        .filter((line) => line.y < firstHeader.y)
        .map(getLineText)
        .join("\n");

    const accountNumber =
        extractHdfcAccountNumber(
            accountHeaderText
        );

    const isInrStatement =
        firstPage.lines.some(
            (line) =>
                normalizeHeader(
                    getLineText(line)
                ).includes(
                    "currency inr"
                )
        );

    if (!isInrStatement) {
        throw new AppError(
            422,
            "Only INR bank statements are supported"
        );
    }

    const transactions:
        BankStatementTransaction[] = [];

    let current:
        BankStatementTransaction | null =
        null;

    let summary:
        StatementSummary | null = null;

    function finalizeCurrent() {
        if (!current) return;

        current.narration =
            normalizeDescription(
                current.narrationLines
                    .join(" ")
            );

        if (
            !current.narration ||
            current.narration.length > 200
        ) {
            throw new AppError(
                422,
                "Missing or unsupported transaction narration"
            );
        }

        transactions.push(current);

        if (
            transactions.length >
            MAX_TRANSACTIONS
        ) {
            throw new AppError(
                400,
                "Maximum 1000 transactions per import"
            );
        }

        current = null;
    }

    for (const page of pages) {
        validatePageLayout(page);

        const footer =
            page.lines.find(
                (line) =>
                    line.y > 700 &&
                    normalizeHeader(
                        getLineText(line)
                    ).startsWith(
                        "hdfc bank limited"
                    )
            );

        if (!footer) {
            throw new AppError(
                422,
                `Unsupported HDFC footer on page ${page.pageNumber}`
            );
        }

        // This particular statement has a
        // different first-page table position.
        const tableStart =
            page.pageNumber === 1
                ? firstHeader.y + 3
                : 225;

        const tableLines =
            page.lines.filter(
                (line) =>
                    line.y >= tableStart &&
                    line.y < footer.y
            );

        for (
            let index = 0;
            index < tableLines.length;
            index++
        ) {
            const line =
                tableLines[index];

            if (
                isStatementSummary(line)
            ) {
                if (
                    page.pageNumber !==
                    pages.length
                ) {
                    throw new AppError(
                        422,
                        "Unexpected statement summary before final page"
                    );
                }

                finalizeCurrent();

                summary =
                    readStatementSummary(
                        tableLines,
                        index
                    );

                break;
            }

            if (
                isTransactionHeader(line)
            ) {
                continue;
            }

            const columns =
                splitLineIntoColumns(
                    line
                );

            const [
                date,
                narration,
                reference,
                valueDate,
                debit,
                credit,
                balance,
            ] = columns;

            const hasFinancialFields =
                Boolean(
                    reference ||
                    valueDate ||
                    debit ||
                    credit ||
                    balance
                );

            if (date) {
                if (
                    !DATE_PATTERN.test(
                        date
                    )
                ) {
                    throw new AppError(
                        422,
                        `Unrecognized transaction row on page ${page.pageNumber}`
                    );
                }

                // New transaction starts.
                finalizeCurrent();

                current =
                    createTransaction(
                        columns,
                        page.pageNumber
                    );

                continue;
            }

            if (hasFinancialFields) {
                throw new AppError(
                    422,
                    `Unexpected financial fields on page ${page.pageNumber}`
                );
            }

            if (narration) {
                // Continuation of the
                // previous transaction.
                if (!current) {
                    throw new AppError(
                        422,
                        `Unexpected narration on page ${page.pageNumber}`
                    );
                }

                current.narrationLines.push(
                    narration
                );

                current.sourceEndPage =
                    page.pageNumber;
            }
        }

        // IMPORTANT:
        // Do not finalize current here.
        // A narration may continue
        // onto the next PDF page.
    }

    finalizeCurrent();

    if (
        transactions.length === 0
    ) {
        throw new AppError(
            422,
            "No bank transactions were found"
        );
    }

    if (!summary) {
        throw new AppError(
            422,
            "Statement summary is missing. Financial reconciliation cannot be completed."
        );
    }

    const reconciliation =
        reconcileStatement(
            transactions,
            summary
        );

    if (
        reconciliation.status !==
        "PASSED"
    ) {
        throw new AppError(
            422,
            `Statement reconciliation failed: ${reconciliation.errors[0]}`
        );
    }

    return {
        rows: transactions.map(
            toImportRow
        ),

        reconciliation,
        accountNumber,
    };
}
