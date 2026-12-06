
import path from "node:path";

import {
    AppError,
} from "../../../utils/AppError.js";

import {
    parseTransactionFile,
} from "../import.parser.js";

import {
    parseHdfcPdf,
} from "../pdf/hdfc-pdf.parser.js";

import {
    readSpreadsheet,
} from "../spreadsheet/spreadsheet.reader.js";

import {
    detectHeader,
} from "../spreadsheet/spreadsheet.columns.js";

import {
    parseFlexibleSpreadsheet,
} from "../spreadsheet/spreadsheet.parser.js";

import {
    reconcileSpreadsheet,
} from "../reconciliation/spreadsheet-reconciliation.js";

import {
    extractHdfcAccountNumber,
    getAccountIdentity,
} from "./account-identity.js";

import {
    generateFileHash,
} from "./source-fingerprint.js";

import type {
    DocumentType,
    ParsedDocument,
} from "./source.types.js";

export async function parseImportDocument(
    userId: string,
    filename: string,
    buffer: Buffer
): Promise<ParsedDocument> {
    const extension = path
        .extname(filename)
        .toLowerCase();

    const fileHash = generateFileHash(
        buffer
    );

    if (extension === ".pdf") {
        const result =
            await parseHdfcPdf(buffer);

        return {
            rows: result.rows,

            documentType: "PDF",

            sourceFormat: "BANK_STATEMENT",

            bank: "HDFC",

            accountIdentity:
                getAccountIdentity(
                    userId,
                    "HDFC",
                    result.accountNumber
                ),

            fileHash,

            reconciliation: {
                ...result.reconciliation,

                summaryVerified: true,
            },
        };
    }

    if (
        ![".csv", ".xls", ".xlsx"]
            .includes(extension)
    ) {
        throw new AppError(
            400,
            "Unsupported document format"
        );
    }

    const documentType =
        extension.slice(1)
            .toUpperCase() as DocumentType;

    const spreadsheet = readSpreadsheet(
        filename,
        buffer
    );

    const header = detectHeader(
        spreadsheet.rows
    );

    if (
        header.format !== "BANK_STATEMENT"
    ) {
        return {
            rows: await parseTransactionFile(
                filename,
                buffer,
                spreadsheet
            ),

            documentType,

            sourceFormat:
                "TRANSACTION_TEMPLATE",

            bank: null,

            accountIdentity: null,

            fileHash,

            reconciliation: null,
        };
    }

    const rows =
        parseFlexibleSpreadsheet(
            spreadsheet
        );

    const metadataText = spreadsheet.rows
        .slice(0, header.rowIndex)
        .map((row) =>
            row
                .map((cell) =>
                    String(cell ?? "")
                )
                .join(" ")
        )
        .join("\n");

    const accountNumber =
        header.bank === "HDFC"
            ? extractHdfcAccountNumber(
                metadataText
            )
            : null;

    // Require an explicit INR metadata signal
    // before trusting spreadsheet account identity.
    const hasInrCurrency =
        /\bCurrency\s*:?\s*INR\b/i.test(
            metadataText
        );

    return {
        rows,

        documentType,

        sourceFormat:
            "BANK_STATEMENT",

        bank: header.bank,

        accountIdentity:
            header.bank && hasInrCurrency
                ? getAccountIdentity(
                    userId,
                    header.bank,
                    accountNumber
                )
                : null,

        fileHash,

        reconciliation:
            reconcileSpreadsheet(rows),
    };
}
