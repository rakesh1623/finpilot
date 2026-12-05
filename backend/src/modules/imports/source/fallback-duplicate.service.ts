import type { Prisma } from "../../../../generated/prisma/index.js";
import { buildFallbackIndex } from "./fallback-duplicate.js";

/** All matches are scoped to the authenticated owner and the exact source account. */
export async function loadFallbackIndex(
    db: Prisma.TransactionClient,
    userId: string,
    sourceAccountId: string | null
) {
    if (!sourceAccountId) return buildFallbackIndex([]);
    // Use original source metadata, not editable transaction date/amount/description.
    // The existing (userId, sourceAccountId, transactionDate) index supports this prefix.
    const candidates = await db.transaction.findMany({
        where: { userId, sourceAccountId },
        select: { id: true, sourceAccountId: true, sourceFingerprint: true, sourceMetadata: true },
    });
    return buildFallbackIndex(candidates);
}

/** Serialize finalization of different statement batches for one account. */
export async function lockStatementAccount(
    tx: Prisma.TransactionClient,
    userId: string,
    sourceAccountId: string | null
): Promise<void> {
    if (!sourceAccountId) return;
    const lockKey = JSON.stringify(["finpilot-statement-account-v1", userId, sourceAccountId]);
    // Return an integer rather than PostgreSQL's void type, which Prisma cannot deserialize.
    await tx.$queryRaw<{ locked: number }[]>`
        SELECT 1 AS locked
        FROM pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))
    `;
}
