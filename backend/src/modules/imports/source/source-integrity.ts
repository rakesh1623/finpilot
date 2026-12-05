import { createHmac, timingSafeEqual } from "node:crypto";

// These structural types accept both prepared rows and persisted Prisma rows.
export interface StatementIntegrityBatch {
    id: string;
    userId: string;
    totalRows: number;
    sourceFormat: string;
    documentType?: string | null;
    sourceBank?: string | null;
    sourceAccountId?: string | null;
    sourceAccountLast4?: string | null;
    fileHash?: string | null;
    reconciliation?: unknown;
    sourceIntegritySeal?: string | null;
}

export interface StatementIntegrityRow {
    rowNumber: number;
    rawData: unknown;
    normalizedData: unknown;
    fingerprint: string;
    status: string;
    sourceFingerprint?: string | null;
    sourceMetadata?: unknown;
    suggestedNature?: string | null;
    duplicateMatch?: string;
}

export function isIntegritySecret(value: unknown): value is string {
    return typeof value === "string" && /^[a-fA-F0-9]{64}$/.test(value);
}

// PostgreSQL JSONB may reorder object keys. Sort recursively, but preserve
// array order and exact string values. Optional object keys follow JSON rules.
function canonicalJson(value: unknown): string {
    return JSON.stringify(value, (_key, item: unknown) => {
        if (item !== null && typeof item === "object" && !Array.isArray(item)) {
            const object = item as Record<string, unknown>;
            return Object.fromEntries(Object.keys(object).sort().map(key => [key, object[key]]));
        }
        return item;
    });
}

function snapshot(batch: StatementIntegrityBatch, rows: readonly StatementIntegrityRow[]) {
    if (batch.sourceFormat !== "BANK_STATEMENT" ||
        !Number.isSafeInteger(batch.totalRows) || batch.totalRows <= 0 ||
        rows.length !== batch.totalRows ||
        rows.some(row => !Number.isSafeInteger(row.rowNumber) || row.rowNumber <= 0) ||
        new Set(rows.map(row => row.rowNumber)).size !== rows.length ||
        rows.some(row => !["PENDING", "DUPLICATE", "REJECTED"].includes(row.status))) {
        throw new Error("Invalid statement source snapshot");
    }

    return {
        version: "finpilot-statement-integrity-v1",
        batch: {
            id: batch.id,
            userId: batch.userId,
            totalRows: batch.totalRows,
            sourceFormat: batch.sourceFormat,
            documentType: batch.documentType ?? null,
            sourceBank: batch.sourceBank ?? null,
            sourceAccountId: batch.sourceAccountId ?? null,
            sourceAccountLast4: batch.sourceAccountLast4 ?? null,
            fileHash: batch.fileHash ?? null,
            reconciliation: batch.reconciliation ?? null,
        },
        rows: [...rows].sort((a, b) => a.rowNumber - b.rowNumber).map(row => ({
            rowNumber: row.rowNumber,
            rawData: row.rawData,
            normalizedData: row.normalizedData,
            fingerprint: row.fingerprint,
            status: row.status,
            sourceFingerprint: row.sourceFingerprint ?? null,
            sourceMetadata: row.sourceMetadata ?? null,
            suggestedNature: row.suggestedNature ?? null,
            duplicateMatch: row.duplicateMatch ?? "NONE",
        })),
    };
}

export function createStatementSeal(
    batch: StatementIntegrityBatch,
    rows: readonly StatementIntegrityRow[],
    secret: string
): string {
    if (!isIntegritySecret(secret)) throw new Error("Invalid statement integrity key");
    return "v1:" + createHmac("sha256", Buffer.from(secret, "hex"))
        .update(canonicalJson(snapshot(batch, rows)), "utf8")
        .digest("hex");
}

export function verifyStatementSeal(
    batch: StatementIntegrityBatch,
    rows: readonly StatementIntegrityRow[],
    secret: string
): boolean {
    const stored = batch.sourceIntegritySeal;
    if (typeof stored !== "string" || !/^v1:[a-f0-9]{64}$/.test(stored)) return false;
    try {
        const expected = createStatementSeal(batch, rows, secret);
        return timingSafeEqual(Buffer.from(stored.slice(3), "hex"), Buffer.from(expected.slice(3), "hex"));
    } catch {
        return false;
    }
}

function asObject(value: unknown): Record<string, unknown> | null {
    return value !== null && typeof value === "object" && !Array.isArray(value)
        ? value as Record<string, unknown> : null;
}

function positiveAmount(value: unknown): string | null {
    if (typeof value !== "string") return null;
    const text = value.trim();
    if (!/^(?:0|[1-9]\d{0,11})(?:\.\d{1,2})?$/.test(text)) return null;
    const [whole, fraction = ""] = text.split(".");
    const paise = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
    return paise > 0n ? `${whole}.${fraction.padEnd(2, "0")}` : null;
}

/** Compare independent stored representations using the existing parser's normalization rules. */
export function getSourceRowIssue(
    batch: StatementIntegrityBatch,
    row: StatementIntegrityRow,
    fingerprintFor: (accountId: string | null, raw: Record<string, string>) => string | null
): string | null {
    // Rejected rows have no normalized financial data, but are covered by the seal.
    if (row.status === "REJECTED") return null;
    if (row.status !== "PENDING" && row.status !== "DUPLICATE") return "Invalid source row status";
    const rawObject = asObject(row.rawData);
    const normalized = asObject(row.normalizedData);
    const metadata = asObject(row.sourceMetadata);
    if (!rawObject || !normalized || !metadata ||
        !Object.values(rawObject).every(value => typeof value === "string")) {
        return "Missing or invalid source row data";
    }
    const raw = rawObject as Record<string, string>;
    const amount = positiveAmount(raw.amount);
    const date = (raw.date ?? "").trim();
    const direction = (raw.type ?? "").trim().toUpperCase();
    const currency = raw.currency?.trim().toUpperCase() || "INR";
    if (!amount || amount !== positiveAmount(normalized.amount) ||
        date !== normalized.date || direction !== normalized.type ||
        currency !== normalized.currency || currency !== "INR" ||
        !["INCOME", "EXPENSE"].includes(direction)) {
        return "Original and normalized financial fields differ";
    }
    const expectedMetadata: Record<string, string> = {
        originalNarration: raw.sourceDescription || raw.description || "",
        reference: raw.reference ?? "",
        originalDate: raw.date ?? "",
        originalAmount: amount,
        originalType: direction,
        currency,
        balance: raw.balance ?? "",
        sourcePage: raw.sourcePage ?? "",
        sourceEndPage: raw.sourceEndPage ?? "",
    };
    if (Object.entries(expectedMetadata).some(([key, value]) => metadata[key] !== value)) {
        return "Original source metadata differs";
    }
    let expected: string | null;
    try {
        expected = fingerprintFor(batch.sourceAccountId ?? null, raw);
    } catch {
        return "Source fingerprint could not be verified";
    }
    if (expected !== (row.sourceFingerprint ?? null)) return "Source fingerprint differs";
    if (row.status === "DUPLICATE" && (!expected || row.duplicateMatch !== "EXACT")) {
        return "Invalid exact duplicate identity";
    }
    if (row.status === "PENDING" && (row.duplicateMatch === "EXACT" ||
        (!expected && row.duplicateMatch !== "POSSIBLE"))) {
        return "Source identity requires explicit duplicate review";
    }
    return null;
}
