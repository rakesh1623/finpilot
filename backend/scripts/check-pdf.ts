
/// <reference types="node" />

import {
    readFile,
} from "node:fs/promises";

import process from "node:process";

import {
    parseHdfcPdf,
} from "../src/modules/imports/pdf/hdfc-pdf.parser.js";

async function main() {
    const filePath = process.argv[2];

    if (!filePath) {
        throw new Error(
            "Provide the PDF file path"
        );
    }

    const buffer = await readFile(
        filePath
    );

    const result =
        await parseHdfcPdf(buffer);

    const crossPageTransactions =
        result.rows.filter(
            (row) =>
                row.rawData.sourcePage !==
                row.rawData.sourceEndPage
        ).length;

    console.log({
        detectedBank: "HDFC",

        documentType: "PDF",

        totalRows:
            result.rows.length,

        crossPageTransactions,

        reconciliation:
            result.reconciliation,
    });
}

main().catch((error) => {
    console.error(
        error instanceof Error
            ? error.message
            : "PDF parsing failed"
    );

    process.exitCode = 1;
});
