
import {
    getDocument,
} from "pdfjs-dist/legacy/build/pdf.mjs";

import {
    AppError,
} from "../../../utils/AppError.js";

import type {
    PdfPage,
    PdfLine,
    PositionedText,
} from "./pdf.types.js";

const MAX_PDF_SIZE = 5 * 1024 * 1024;

const MAX_PAGES = 50;

const MAX_TEXT_ITEMS = 100_000;
const MAX_TEXT_CHARS = 2_000_000;
const MAX_ITEM_CHARS = 16_384;

const LINE_TOLERANCE = 1.5;

function groupTextIntoLines(
    items: PositionedText[]
): PdfLine[] {
    const sorted = [...items].sort(
        (a, b) => a.y - b.y || a.x - b.x
    );

    const lines: PdfLine[] = [];

    for (const item of sorted) {
        const previousLine = lines.at(-1);

        if (
            previousLine &&
            Math.abs(
                previousLine.y - item.y
            ) <= LINE_TOLERANCE
        ) {
            previousLine.items.push(item);
        } else {
            lines.push({
                y: item.y,
                items: [item],
            });
        }
    }

    for (const line of lines) {
        line.items.sort(
            (a, b) => a.x - b.x
        );
    }

    return lines;
}

export function getLineText(
    line: PdfLine
): string {
    return line.items
        .map((item) => item.text)
        .join(" ")
        .trim();
}

export async function readPdf(
    buffer: Buffer
): Promise<PdfPage[]> {
    if (
        buffer.length === 0 ||
        buffer.length > MAX_PDF_SIZE
    ) {
        throw new AppError(
            400,
            "Invalid PDF file size"
        );
    }

    if (
        buffer.subarray(0, 5)
            .toString("ascii") !== "%PDF-"
    ) {
        throw new AppError(
            400,
            "The uploaded file is not a valid PDF"
        );
    }

    const loadingTask = getDocument({
        data: Uint8Array.from(buffer),
        stopAtErrors: true,
        useSystemFonts: true,
        verbosity: 0,
    });

    try {
        const document =
            await loadingTask.promise;

        if (
            document.numPages < 1 ||
            document.numPages > MAX_PAGES
        ) {
            throw new AppError(
                400,
                "PDF statements must contain between 1 and 50 pages"
            );
        }

        const pages: PdfPage[] = [];

        let totalTextItems = 0;
        let totalTextChars = 0;

        for (
            let pageNumber = 1;
            pageNumber <= document.numPages;
            pageNumber++
        ) {
            const page =
                await document.getPage(
                    pageNumber
                );

            try {
                const viewport =
                    page.getViewport({
                        scale: 1,
                    });

                if (!Number.isFinite(viewport.width) || !Number.isFinite(viewport.height) || viewport.width <= 0 || viewport.height <= 0) {
                    throw new AppError(422, "Invalid PDF page dimensions");
                }
                const items: PositionedText[] = [];
                // Read text incrementally; do not first materialize an entire page's text.
                const reader = page.streamTextContent().getReader();
                let finished = false;
                try {
                    for (; ;) {
                        const { done, value } = await reader.read();
                        if (done) { finished = true; break; }
                        totalTextItems += value.items.length;
                        if (totalTextItems > MAX_TEXT_ITEMS) throw new AppError(413, "PDF contains too much text");
                        for (const item of value.items) {
                            if (!("str" in item)) continue;
                            totalTextChars += item.str.length;
                            if (item.str.length > MAX_ITEM_CHARS || totalTextChars > MAX_TEXT_CHARS) throw new AppError(413, "PDF contains too much text");
                            const text = item.str.trim();
                            if (!text) continue;
                            const [x, y] = viewport.convertToViewportPoint(item.transform[4], item.transform[5]);
                            if (!Number.isFinite(x) || !Number.isFinite(y)) throw new AppError(422, "Invalid PDF text coordinates");
                            items.push({ text, x, y });
                        }
                    }
                } finally {
                    if (!finished) await reader.cancel().catch(() => undefined);
                    reader.releaseLock();
                }

                if (items.length === 0) {
                    throw new AppError(
                        422,
                        `Page ${pageNumber} has no extractable text. Scanned PDF statements are not supported yet.`
                    );
                }

                pages.push({
                    pageNumber,
                    width: viewport.width,
                    height: viewport.height,

                    lines:
                        groupTextIntoLines(
                            items
                        ),
                });
            } finally {
                page.cleanup();
            }
        }

        return pages;
    } catch (error) {
        if (error instanceof AppError) {
            throw error;
        }

        if (
            error instanceof Error &&
            error.name === "PasswordException"
        ) {
            throw new AppError(
                400,
                "Password-protected PDFs are not supported yet. Please upload an unlocked statement."
            );
        }

        throw new AppError(
            422,
            "Unable to extract text from this PDF. The document may be corrupted or unsupported."
        );
    } finally {
        await loadingTask
            .destroy()
            .catch(() => undefined);
    }
}
