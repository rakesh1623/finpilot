
import "dotenv/config";

import path from "node:path";

import {
    readFile,
} from "node:fs/promises";

import {
    parseImportDocument,
} from "../src/modules/imports/source/document-parser.js";

import {
    generateSourceFingerprint,
} from "../src/modules/imports/source/source-fingerprint.js";

import type {
    ParsedDocument,
} from "../src/modules/imports/source/source.types.js";

function collectFingerprints(
    document: ParsedDocument
) {
    const keys = new Map<string, number>();

    let missing = 0;

    for (const row of document.rows) {
        const key =
            generateSourceFingerprint(
                document.accountIdentity
                    ?.sourceAccountId ?? null,
                row.rawData
            );

        if (!key) {
            missing++;
            continue;
        }

        keys.set(
            key,
            (keys.get(key) ?? 0) + 1
        );
    }

    return {
        keys,
        missing,
    };
}

async function main() {
    const pdfPath = process.argv[2];
    const excelPath = process.argv[3];

    if (!pdfPath || !excelPath) {
        throw new Error(
            "Provide both PDF and Excel paths"
        );
    }

    const userId = "local-parity-test";

    const pdf =
        await parseImportDocument(
            userId,
            path.basename(pdfPath),
            await readFile(pdfPath)
        );

    const excel =
        await parseImportDocument(
            userId,
            path.basename(excelPath),
            await readFile(excelPath)
        );

    const sameAccount = Boolean(
        pdf.accountIdentity &&
        excel.accountIdentity &&
        pdf.accountIdentity.sourceAccountId ===
        excel.accountIdentity.sourceAccountId
    );

    const pdfResult =
        collectFingerprints(pdf);

    const excelResult =
        collectFingerprints(excel);

    let matched = 0;

    for (
        const [key, count]
        of pdfResult.keys
    ) {
        // Count only unambiguous
        // one-to-one matches.
        if (
            count === 1 &&
            excelResult.keys.get(key) === 1
        ) {
            matched++;
        }
    }

    console.log({
        sameAccount,

        pdfAccountDetected:
            Boolean(pdf.accountIdentity),

        excelAccountDetected:
            Boolean(excel.accountIdentity),

        pdfRows: pdf.rows.length,

        excelRows: excel.rows.length,

        exactCrossFormatMatches:
            matched,

        unmatchedPdfRows:
            pdf.rows.length - matched,

        unmatchedExcelRows:
            excel.rows.length - matched,

        pdfMissingIdentity:
            pdfResult.missing,

        excelMissingIdentity:
            excelResult.missing,

        pdfReconciliation:
            pdf.reconciliation?.status,

        excelReconciliation:
            excel.reconciliation?.status,
    });
}

main().catch((error) => {
    console.error(
        error instanceof Error
            ? error.message
            : "Cross-format test failed"
    );

    process.exitCode = 1;
});
