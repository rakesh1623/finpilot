import { Prisma, type Transaction, type Category, type TransactionType, type TransactionNature } from "../../../generated/prisma/index.js";
import { prisma } from "../../lib/prisma.js";
import { AppError } from "../../utils/AppError.js";

// PostgreSQL timestamps in the current Prisma schema are timestamp(3) without
// time zone and represent UTC. Bind ISO strings and cast explicitly.
const timestamp = (date: Date) => Prisma.sql`${date.toISOString()}::timestamp`;
const monthRange = (year: number, month: number) => ({
    start: new Date(Date.UTC(year, month - 1, 1)),
    end: new Date(Date.UTC(year, month, 1)),
});
const visibleCategory = (userId: string) => Prisma.sql`(c."userId" = ${userId} OR c."userId" IS NULL)`;

// All SQL fragments below are static or parameterized. No $queryRawUnsafe.
// Preserve Prisma contains/ILIKE pattern semantics, including % and _.
const contains = (search: string) => Prisma.sql`(t."description" ILIKE ${`%${search}%`} OR t."merchant" ILIKE ${`%${search}%`})`;

export type TransactionFilters = {
    page: number; limit: number; type?: TransactionType; categoryId?: string;
    search?: string; from?: Date; to?: Date; sort: "newest" | "oldest";
};

function transactionPredicate(userId: string, filters: TransactionFilters) {
    const parts = [Prisma.sql`t."userId" = ${userId}`];
    if (filters.type) parts.push(Prisma.sql`t."type" = ${filters.type}::"TransactionType"`);
    if (filters.categoryId) parts.push(Prisma.sql`t."categoryId" = ${filters.categoryId}`);
    if (filters.search) parts.push(contains(filters.search));
    if (filters.from) parts.push(Prisma.sql`t."transactionDate" >= ${timestamp(filters.from)}`);
    if (filters.to) parts.push(Prisma.sql`t."transactionDate" <= ${timestamp(filters.to)}`);
    return Prisma.join(parts, " AND ");
}

// Explicit scalar projection keeps Decimal, Date and JSON types intact and
// prevents accidentally returning new database columns. Cast enum fields to text.
const transactionColumns = Prisma.sql`p."id", p."userId", p."categoryId", p."amount", p."currency",
    p."type"::text AS "type", p."description", p."merchant", p."transactionDate", p."fingerprint",
    p."createdAt", p."updatedAt", p."nature"::text AS "nature", p."paymentMethod"::text AS "paymentMethod",
    p."sourceAccountId", p."sourceFingerprint", p."sourceMetadata"`;
const categoryColumns = Prisma.sql`c."id" AS "joinedCategoryId", c."userId" AS "joinedCategoryUserId",
    c."name" AS "joinedCategoryName", c."type"::text AS "joinedCategoryType", c."createdAt" AS "joinedCategoryCreatedAt"`;

type JoinedCategory = {
    joinedCategoryId: string | null; joinedCategoryUserId: string | null;
    joinedCategoryName: string | null; joinedCategoryType: TransactionType | null;
    joinedCategoryCreatedAt: Date | null;
};
type JoinedTransaction = Transaction & JoinedCategory;
// On an empty page only the count/summary is read; the other fields are null.
type EmptyPage<T> = Omit<T, "id"> & { id: null };
type PageRow<T> = T | EmptyPage<T>;
function unpackTransaction(row: JoinedTransaction) {
    const { joinedCategoryId, joinedCategoryUserId, joinedCategoryName, joinedCategoryType, joinedCategoryCreatedAt, ...transaction } = row;
    const category: Category | null = joinedCategoryId === null ? null : {
        id: joinedCategoryId, userId: joinedCategoryUserId,
        name: joinedCategoryName!, type: joinedCategoryType!, createdAt: joinedCategoryCreatedAt!,
    };
    return { ...transaction, category };
}

export async function readTransactionPage(userId: string, filters: TransactionFilters) {
    const skip = (filters.page - 1) * filters.limit;
    if (!Number.isSafeInteger(skip) || skip < 0) throw new AppError(400, "Invalid pagination offset");
    const predicate = transactionPredicate(userId, filters);
    const direction = filters.sort === "newest" ? Prisma.sql`DESC` : Prisma.sql`ASC`;
    // A single statement provides one MVCC snapshot for count and page, even
    // when the requested page is empty. The left join returns a sentinel row.
    const rows = await prisma.$queryRaw<PageRow<JoinedTransaction & { totalCount: bigint }>[]>(Prisma.sql`
        WITH total AS (SELECT COUNT(*) AS n FROM "Transaction" t WHERE ${predicate}),
        page AS (
            SELECT t.* FROM "Transaction" t WHERE ${predicate}
            ORDER BY t."transactionDate" ${direction}, t."id" ${direction}
            LIMIT ${filters.limit} OFFSET ${skip}
        )
        SELECT ${transactionColumns}, ${categoryColumns}, total.n AS "totalCount"
        FROM total LEFT JOIN page p ON TRUE
        LEFT JOIN "Category" c ON c."id" = p."categoryId" AND ${visibleCategory(userId)}
        ORDER BY p."transactionDate" ${direction}, p."id" ${direction}
    `);
    const total = Number(rows[0]?.totalCount ?? 0n);
    if (!Number.isSafeInteger(total)) throw new Error("Transaction count exceeds safe integer range");
    const transactions = rows.filter((row): row is JoinedTransaction & { totalCount: bigint } => row.id !== null).map(({ totalCount: _, ...row }) => unpackTransaction(row));
    return { transactions, pagination: { page: filters.page, limit: filters.limit, total, totalPages: Math.ceil(total / filters.limit) } };
}

export async function readRecentTransactions(userId: string, limit: number) {
    const rows = await prisma.$queryRaw<JoinedTransaction[]>(Prisma.sql`
        WITH page AS (
            SELECT t.* FROM "Transaction" t WHERE t."userId" = ${userId}
            ORDER BY t."transactionDate" DESC, t."createdAt" DESC, t."id" DESC LIMIT ${limit}
        )
        SELECT ${transactionColumns}, ${categoryColumns}
        FROM page p LEFT JOIN "Category" c ON c."id" = p."categoryId" AND ${visibleCategory(userId)}
        ORDER BY p."transactionDate" DESC, p."createdAt" DESC, p."id" DESC
    `);
    return rows.map(row => {
        const { category, ...transaction } = unpackTransaction(row);
        return { ...transaction, category: category ? { id: category.id, name: category.name } : null };
    });
}

export async function readCategorySpending(userId: string, period: { year: number; month: number }) {
    const { start, end } = monthRange(period.year, period.month);
    return prisma.$queryRaw<{ categoryId: string | null; categoryName: string | null; amount: Prisma.Decimal; transactionCount: number }[]>(Prisma.sql`
        WITH spending AS (
            SELECT t."categoryId", SUM(t."amount") AS amount, COUNT(*)::int AS "transactionCount"
            FROM "Transaction" t
            WHERE t."userId" = ${userId} AND t."currency" = 'INR' AND t."nature" = 'REGULAR' AND t."type" = 'EXPENSE'
              AND t."transactionDate" >= ${timestamp(start)} AND t."transactionDate" < ${timestamp(end)}
            GROUP BY t."categoryId"
        )
        SELECT s.*, c."name" AS "categoryName" FROM spending s
        LEFT JOIN "Category" c ON c."id" = s."categoryId" AND ${visibleCategory(userId)}
        ORDER BY s."categoryId" NULLS LAST
    `);
}

export async function readMonthlyGroups(userId: string, start: Date, end: Date) {
    return prisma.$queryRaw<{ monthStart: Date; type: TransactionType; amount: Prisma.Decimal }[]>(Prisma.sql`
        SELECT date_trunc('month', t."transactionDate") AS "monthStart", t."type"::text AS "type", SUM(t."amount") AS amount
        FROM "Transaction" t
        WHERE t."userId" = ${userId} AND t."currency" = 'INR' AND t."nature" = 'REGULAR'
          AND t."transactionDate" >= ${timestamp(start)} AND t."transactionDate" < ${timestamp(end)}
        GROUP BY date_trunc('month', t."transactionDate"), t."type"
    `);
}

export async function readBudgetSpending(userId: string, period: { year: number; month: number }) {
    const { start, end } = monthRange(period.year, period.month);
    return prisma.$queryRaw<{ id: string; categoryId: string; categoryName: string; monthlyLimit: Prisma.Decimal; spent: Prisma.Decimal }[]>(Prisma.sql`
        WITH spending AS (
            SELECT t."categoryId", SUM(t."amount") AS amount FROM "Transaction" t
            WHERE t."userId" = ${userId} AND t."currency" = 'INR' AND t."nature" = 'REGULAR' AND t."type" = 'EXPENSE'
              AND t."transactionDate" >= ${timestamp(start)} AND t."transactionDate" < ${timestamp(end)}
            GROUP BY t."categoryId"
        )
        SELECT b."id", b."categoryId", c."name" AS "categoryName", b."monthlyLimit", COALESCE(s.amount, 0::numeric) AS spent
        FROM "Budget" b JOIN "Category" c ON c."id" = b."categoryId" AND ${visibleCategory(userId)}
        LEFT JOIN spending s ON s."categoryId" = b."categoryId"
        WHERE b."userId" = ${userId} AND b."month" = ${period.month} AND b."year" = ${period.year}
        ORDER BY b."id"
    `);
}

type SearchInput = { search: string; type: TransactionType | null; month: number | null; year: number | null; limit: number };
type SearchGroup = { type: TransactionType; nature: TransactionNature; amount: string; count: number };
type SearchRow = Pick<Transaction, "id" | "amount" | "description" | "merchant" | "type" | "nature" | "paymentMethod" | "transactionDate"> & {
    categoryName: string | null; groups: SearchGroup[];
};

export async function readFinancialSearch(userId: string, input: SearchInput, matchedNature?: TransactionNature) {
    const parts = [Prisma.sql`t."userId" = ${userId}`, Prisma.sql`t."currency" = 'INR'`];
    if (input.type) parts.push(Prisma.sql`t."type" = ${input.type}::"TransactionType"`);
    if (input.month !== null && input.year !== null) {
        const { start, end } = monthRange(input.year, input.month);
        parts.push(Prisma.sql`t."transactionDate" >= ${timestamp(start)} AND t."transactionDate" < ${timestamp(end)}`);
    }
    if (matchedNature) parts.push(Prisma.sql`t."nature" = ${matchedNature}::"TransactionNature"`);
    else parts.push(Prisma.sql`(${contains(input.search.trim())} OR EXISTS (
        SELECT 1 FROM "Category" c WHERE c."id" = t."categoryId" AND ${visibleCategory(userId)}
        AND c."name" ILIKE ${`%${input.search.trim()}%`}
    ))`);
    const predicate = Prisma.join(parts, " AND ");
    // Independent page and aggregate scans in the same statement/snapshot.
    // Numeric sums are encoded as text inside JSON, never JS floating point.
    const rows = await prisma.$queryRaw<PageRow<SearchRow>[]>(Prisma.sql`
        WITH grouped AS (
            SELECT t."type", t."nature", SUM(t."amount")::text AS amount, COUNT(*)::int AS count
            FROM "Transaction" t WHERE ${predicate} GROUP BY t."type", t."nature"
        ), summary AS (
            SELECT COALESCE(jsonb_agg(jsonb_build_object('type', g."type"::text, 'nature', g."nature"::text,
                'amount', g.amount, 'count', g.count) ORDER BY g."type", g."nature"), '[]'::jsonb) AS "groups" FROM grouped g
        ), page AS (
            SELECT t.* FROM "Transaction" t WHERE ${predicate}
            ORDER BY t."transactionDate" DESC, t."id" DESC LIMIT ${input.limit}
        )
        SELECT p."id", p."amount", p."description", p."merchant", p."type"::text AS "type",
            p."nature"::text AS "nature", p."paymentMethod"::text AS "paymentMethod", p."transactionDate",
            c."name" AS "categoryName", summary."groups"
        FROM summary LEFT JOIN page p ON TRUE
        LEFT JOIN "Category" c ON c."id" = p."categoryId" AND ${visibleCategory(userId)}
        ORDER BY p."transactionDate" DESC, p."id" DESC
    `);
    return {
        summary: (rows[0]?.groups ?? []).map(g => ({ type: g.type, nature: g.nature, _sum: { amount: g.amount }, _count: { _all: g.count } })),
        transactions: rows.filter((row): row is SearchRow => row.id !== null).map(({ groups: _, categoryName, ...row }) => ({ ...row, category: categoryName === null ? null : { name: categoryName } })),
    };
}
