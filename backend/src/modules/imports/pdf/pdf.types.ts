
export interface PositionedText {
    text: string;
    x: number;
    y: number;
}

export interface PdfLine {
    y: number;
    items: PositionedText[];
}

export interface PdfPage {
    pageNumber: number;
    width: number;
    height: number;
    lines: PdfLine[];
}

export interface StatementSummary {
    openingBalance: string;
    closingBalance: string;

    debitCount: number;
    creditCount: number;

    debitTotal: string;
    creditTotal: string;
}

export interface BankStatementTransaction {
    date: string;
    narration: string;
    narrationLines: string[];

    reference: string;
    valueDate: string;

    debit: string;
    credit: string;
    balance: string;

    sourcePage: number;
    sourceEndPage: number;
}

export interface ReconciliationResult {
    status: "PASSED" | "FAILED";

    transactionCount: number;
    debitCount: number;
    creditCount: number;

    debitTotal: string;
    creditTotal: string;

    openingBalance: string;
    closingBalance: string;

    balanceMismatchCount: number;

    errors: string[];
}
