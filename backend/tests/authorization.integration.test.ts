import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID, randomBytes, createHash } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";

// No service imports or database writes before the opt-in checks.
test("FinPilot authorization through real HTTP routes and PostgreSQL", {
    skip: process.env.FINPILOT_RUN_DB_TESTS !== "1", timeout: 900_000,
}, async t => {
    assert.equal(process.env.NODE_ENV, "test");
    const url = process.env.DATABASE_URL;
    assert.ok(url && url === process.env.FINPILOT_TEST_DATABASE_URL, "Both URLs must point to the disposable test database");
    assert.ok(["postgresql:", "postgres:"].includes(new URL(url).protocol));
    const origin = "http://localhost:3000";
    process.env.JWT_SECRET = randomBytes(32).toString("hex");
    process.env.JWT_EXPIRES_IN = "1d";
    process.env.FRONTEND_URL = origin;
    process.env.OPENAI_API_KEY = "test-only-not-a-real-api-key";
    process.env.IMPORT_SOURCE_SECRET = randomBytes(32).toString("hex");
    process.env.IMPORT_INTEGRITY_SECRET = randomBytes(32).toString("hex");
    const { prisma } = await import("../src/lib/prisma.js");
    const { default: app } = await import("../src/app.js");
    const { openai } = await import("../src/lib/openai.js");
    const { executeFinancialTool } = await import("../src/modules/ai/ai.tools.js");
    const { sealNewStatement } = await import("../src/modules/imports/source/statement-integrity.service.js");
    const { generateSourceFingerprint } = await import("../src/modules/imports/source/source-fingerprint.js");
    const { generateTransactionFingerprint } = await import("../src/modules/imports/import.fingerprint.js");
    const { issueSessionToken } = await import("../src/modules/auth/session-token.js");
    // Explicitly prohibit outbound model requests in this suite.
    const model = t.mock.method(openai.responses, "create", async () => { throw new Error("Unexpected external model call in authorization test"); });
    const prefix = `isolation-${randomUUID()}`;
    const hash = (s: string) => createHash("sha256").update(s).digest("hex");
    const userIds: string[] = [];
    const globalIds: string[] = [];
    const server = app.listen(0, "127.0.0.1");
    const period = { month: 11, year: 2026 };
    const date = "2026-11-15";
    const txDate = `${date}T00:00:00.000Z`;
    try {
        await once(server, "listening");
        const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
        type Options = { method?: string; token?: string; body?: unknown; form?: FormData; expectedUser?: string; cookie?: string };
        async function request(path: string, opts: Options = {}) {
            const headers = new Headers({ Origin: origin });
            if (opts.token) headers.set("Authorization", `Bearer ${opts.token}`);
            if (opts.cookie) headers.set("Cookie", opts.cookie);
            if (opts.expectedUser !== undefined) headers.set("x-finpilot-user-id", opts.expectedUser);
            if (opts.body !== undefined) headers.set("Content-Type", "application/json");
            const response = await fetch(base + path, { method: opts.method ?? "GET", headers,
                ...(opts.form ? { body: opts.form } : opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
                signal: AbortSignal.timeout(60_000) });
            const body: unknown = await response.json();
            return { status: response.status, body, headers: response.headers };
        }
        async function expect(path: string, status: number, opts: Options = {}) {
            const r = await request(path, opts);
            assert.equal(r.status, status, `${opts.method ?? "GET"} ${path}`);
            return r;
        }
        async function owner(label: string) {
            const user = await prisma.user.create({ data: { name: `Synthetic ${label}`, email: `${prefix}-${label}@example.invalid`, passwordHash: "fixture-not-a-login-password" } });
            userIds.push(user.id);
            const session = issueSessionToken(user.id, process.env.JWT_SECRET!, 3600);
            await prisma.authSession.create({ data: { id: session.id, userId: user.id, expiresAt: session.expiresAt } });
            const category = await prisma.category.create({ data: { userId: user.id, name: `${prefix.slice(0, 30)}-${label}`, type: "EXPENSE" } });
            return { id: user.id, token: session.token, categoryId: category.id, marker: `${prefix}-${label}` };
        }
        type Owner = Awaited<ReturnType<typeof owner>>;
        const a = await owner("A");
        const global = await prisma.category.create({ data: { name: `${prefix.slice(0, 30)}-global`, type: "EXPENSE" } });
        globalIds.push(global.id);
        async function stage(o: Owner) {
            const account = hash(o.id + ":account");
            const reference = `REF${randomBytes(8).toString("hex").toUpperCase()}`;
            const rawData = { date, description: o.marker, sourceDescription: o.marker, amount: "10.25", type: "EXPENSE", currency: "INR", sourceBank: "HDFC", reference, balance: "989.75", sourcePage: "1", sourceEndPage: "1", suggestedPaymentMethod: "UPI", statementReviewRequired: "true" };
            const normalizedData = { date, description: o.marker, amount: "10.25", type: "EXPENSE" as const, currency: "INR" as const, merchant: null, category: null, categoryId: o.categoryId };
            const sourceFingerprint = generateSourceFingerprint(account, rawData); assert.ok(sourceFingerprint);
            const row = { rowNumber: 1, rawData, normalizedData, fingerprint: generateTransactionFingerprint(normalizedData), sourceFingerprint,
                sourceMetadata: { originalNarration: o.marker, reference, originalDate: date, originalAmount: "10.25", originalType: "EXPENSE", currency: "INR", balance: "989.75", sourcePage: "1", sourceEndPage: "1" },
                status: "PENDING" as const, reviewStatus: "PENDING" as const, duplicateMatch: "NONE" as const, suggestedNature: "REGULAR" as const };
            const data = { id: randomUUID(), userId: o.id, filename: `${o.marker}.pdf`, status: "REVIEW" as const, totalRows: 1, sourceFormat: "BANK_STATEMENT" as const, documentType: "PDF" as const, sourceBank: "HDFC", sourceAccountId: account, sourceAccountLast4: "0001", fileHash: hash(randomUUID()), reconciliation: { status: "PASSED", transactionCount: 1, summaryVerified: true, errors: [], balanceMismatchCount: 0, debitCount: 1, creditCount: 0, debitTotal: "10.25", creditTotal: "0.00", openingBalance: "1000.00", closingBalance: "989.75" } };
            return prisma.importBatch.create({ data: { ...data, sourceIntegritySeal: sealNewStatement(data, [row]), rows: { create: row } }, include: { rows: true } });
        }
        async function fixtures(o: Owner, amount: string) {
            const transaction = await prisma.transaction.create({ data: { userId: o.id, categoryId: o.categoryId, description: o.marker, amount, type: "EXPENSE", currency: "INR", transactionDate: new Date(txDate) } });
            const budget = await prisma.budget.create({ data: { userId: o.id, categoryId: o.categoryId, monthlyLimit: "500.00", ...period } });
            const reviewedData = { amount: "21.50", currency: "INR", date, merchant: null, description: o.marker, type: "EXPENSE", categoryId: o.categoryId };
            const receipt = await prisma.receiptScan.create({ data: { userId: o.id, filename: `${o.marker}.jpg`, imageHash: hash(randomUUID()), reviewedData, extractedData: {} } });
            const conversation = await prisma.aIConversation.create({ data: { userId: o.id, title: o.marker, messages: { create: { role: "USER", content: o.marker } } } });
            const batch = await stage(o);
            return { transaction, budget, receipt, conversation, batch, row: batch.rows[0]! };
        }
        const fa = await fixtures(a, "12.34");
        const analyticsPaths = ["/analytics/overview?month=11&year=2026", "/analytics/categories?month=11&year=2026", "/analytics/trends?month=11&year=2026&months=2", "/analytics/budgets?month=11&year=2026", "/analytics/recent?limit=50"];
        const toolInputs: [string, object][] = [
            ["get_financial_overview", period], ["get_category_spending", period], ["get_budget_status", period],
            ["compare_monthly_spending", { baseMonth: 10, baseYear: 2026, targetMonth: 11, targetYear: 2026 }],
            ["get_spending_trends", { ...period, months: 2 }], ["search_transactions", { search: prefix, type: null, month: null, year: null, limit: 20 }],
            ["get_top_expenses", { ...period, limit: 20 }], ["get_budget_recommendations", period], ["get_savings_analysis", { ...period, months: 2 }],
        ];
        const analytics = async (o: Owner) => Promise.all(analyticsPaths.map(async p => (await expect(p, 200, { token: o.token })).body));
        const tools = async (o: Owner) => Promise.all(toolInputs.map(([name, input]) => executeFinancialTool(name, JSON.stringify(input), o.id)));
        const baseline = await analytics(a);
        const toolBaseline = await tools(a);
        for (const result of toolBaseline) assert.ok(result && typeof result === "object" && !("error" in result));
        const b = await owner("B");
        const fb = await fixtures(b, "98765.43");
        const asA = { token: a.token };
        const asB = { token: b.token };
        const rowA = `/imports/${fa.batch.id}/reviews/${fa.row.id}`;
        const rowB = `/imports/${fb.batch.id}/reviews/${fb.row.id}`;
        const approve = { action: "APPROVE", expectedVersion: 0 };
        const exclude = { action: "EXCLUDE", expectedVersion: 0 };
        const bulk = (rowIds: string[]) => ({ action: "EXCLUDE", rows: rowIds.map(rowId => ({ rowId, expectedVersion: 0 })) });
        const contains = (body: unknown, id: string) => assert.ok(JSON.stringify(body).includes(id), `Expected fixture ${id}`);
        const omits = (body: unknown, id: string) => assert.ok(!JSON.stringify(body).includes(id), "Foreign fixture leaked");
        const deny = (path: string, method = "GET", body?: unknown) => expect(path, 404, { ...asA, method, body });
        async function snapshot() {
            const where = { userId: { in: userIds } };
            const orderBy = { id: "asc" as const };
            return Promise.all([
                prisma.transaction.findMany({ where, orderBy }), prisma.category.findMany({ where: { OR: [where, { id: { in: globalIds } }] }, orderBy }),
                prisma.budget.findMany({ where, orderBy }), prisma.receiptScan.findMany({ where, orderBy }), prisma.importBatch.findMany({ where, orderBy }),
                prisma.transactionImport.findMany({ where: { importBatch: where }, orderBy }), prisma.aIConversation.findMany({ where, orderBy }),
                prisma.aIMessage.findMany({ where: { conversation: where }, orderBy }),
            ]);
        }
        async function unchanged(run: () => Promise<unknown>) { const before = await snapshot(); await run(); assert.deepEqual(await snapshot(), before); }
        await t.test("all private router families reject unauthenticated requests", async () => {
            for (const path of ["/transactions", "/categories", "/budgets", "/analytics/overview", "/imports", "/receipts", "/ai/conversations", "/auth/me"]) await expect(path, 401);
            for (const path of ["/imports/upload", "/receipts/scan", "/ai/chat", "/ai/chat/stream", "/auth/logout-all"]) await expect(path, 401, { method: "POST" });
        });
        await t.test("transaction list and search isolate owners even with forged query userId", async () => {
            const result = await expect(`/transactions?userId=${b.id}`, 200, asA); contains(result.body, fa.transaction.id); omits(result.body, fb.transaction.id);
            omits((await expect(`/transactions?search=${encodeURIComponent(b.marker)}`, 200, asA)).body, fb.transaction.id);
            contains((await expect("/transactions", 200, asB)).body, fb.transaction.id);
        });
        await t.test("foreign transaction read, patch and delete return 404 without writes", () => unchanged(async () => {
            const path = `/transactions/${fb.transaction.id}`;
            await deny(path); await deny(path, "PATCH", { description: "Unauthorized" }); await deny(path, "DELETE");
            await deny(`/transactions/${randomUUID()}`);
        }));
        await t.test("foreign category assignment on transaction create or patch is rejected", () => unchanged(async () => {
            await deny("/transactions", "POST", { amount: "1.00", description: "Synthetic", type: "EXPENSE", transactionDate: txDate, categoryId: b.categoryId });
            await deny(`/transactions/${fa.transaction.id}`, "PATCH", { categoryId: b.categoryId });
        }));
        await t.test("transaction ownership and source fields cannot be injected", () => unchanged(async () => {
            await expect("/transactions", 400, { ...asA, method: "POST", body: { amount: "1.00", description: "Synthetic", type: "EXPENSE", transactionDate: txDate, userId: b.id } });
            await expect(`/transactions/${fa.transaction.id}`, 400, { ...asA, method: "PATCH", body: { description: "Synthetic", userId: b.id } });
        }));
        await t.test("category listing includes own and global but not foreign categories", async () => {
            const result = await expect("/categories", 200, asA); contains(result.body, a.categoryId); contains(result.body, global.id); omits(result.body, b.categoryId);
        });
        await t.test("foreign and global category mutations are denied without cascades", () => unchanged(async () => {
            for (const id of [b.categoryId, global.id]) { await deny(`/categories/${id}`, "PATCH", { name: "Unauthorized" }); await deny(`/categories/${id}`, "DELETE"); }
        }));
        await t.test("budget list, read, update and delete isolate owners", () => unchanged(async () => {
            const result = await expect("/budgets", 200, asA); contains(result.body, fa.budget.id); omits(result.body, fb.budget.id);
            const path = `/budgets/${fb.budget.id}`; await deny(path); await deny(path, "PATCH", { monthlyLimit: "999.00" }); await deny(path, "DELETE");
        }));
        await t.test("budget cannot reference foreign category or inject owner", () => unchanged(async () => {
            await deny("/budgets", "POST", { categoryId: b.categoryId, monthlyLimit: "100.00", ...period });
            await expect("/budgets", 400, { ...asA, method: "POST", body: { categoryId: global.id, monthlyLimit: "100.00", ...period, userId: b.id } });
        }));
        await t.test("all five analytics endpoints unchanged after foreign financial records inserted", async () => {
            assert.deepEqual(await analytics(a), baseline);
            for (const body of await analytics(a)) omits(body, b.marker);
        });
        await t.test("all nine AI financial tools unchanged after foreign records inserted", async () => {
            assert.deepEqual(await tools(a), toolBaseline);
            const r = await executeFinancialTool("search_transactions", JSON.stringify({ search: b.marker, type: null, month: null, year: null, limit: 20 }), a.id);
            assert.equal((r as { totalMatches: number }).totalMatches, 0);
        });
        await t.test("AI tool userId override is rejected", async () => {
            for (const [name, input] of toolInputs) {
                const r = await executeFinancialTool(name, JSON.stringify({ ...input, userId: b.id }), a.id);
                assert.equal((r as { error: string }).error, "Invalid tool arguments");
            }
        });
        await t.test("import history and preview isolate owners", async () => {
            const r = await expect("/imports", 200, asA); contains(r.body, fa.batch.id); omits(r.body, fb.batch.id);
            contains((await expect(`/imports/${fa.batch.id}`, 200, asA)).body, fa.row.id);
            await deny(`/imports/${fb.batch.id}`);
        });
        await t.test("foreign import confirm and cancel cannot mutate data", () => unchanged(async () => {
            await deny(`/imports/${fb.batch.id}/confirm`, "POST"); await deny(`/imports/${fb.batch.id}`, "DELETE");
        }));
        await t.test("foreign review batch and row are denied", () => unchanged(async () => {
            await deny(`/imports/${fb.batch.id}/reviews`); await deny(rowB, "PATCH", approve);
            await deny(`/imports/${fb.batch.id}/reviews/bulk`, "POST", bulk([fb.row.id]));
        }));
        await t.test("own batch cannot be used to access foreign row", () => unchanged(async () => {
            await deny(`/imports/${fa.batch.id}/reviews/${fb.row.id}`, "PATCH", exclude);
            await deny(`/imports/${fa.batch.id}/reviews/bulk`, "POST", bulk([fa.row.id, fb.row.id]));
        }));
        await t.test("review category assignment cannot cross owner boundary", () => unchanged(async () => {
            await expect(rowA, 400, { ...asA, method: "PATCH", body: { ...approve, changes: { categoryId: b.categoryId } } });
        }));
        await t.test("receipt list and detail isolate owners", async () => {
            const r = await expect("/receipts", 200, asA); contains(r.body, fa.receipt.id); omits(r.body, fb.receipt.id);
            contains((await expect(`/receipts/${fa.receipt.id}`, 200, asA)).body, fa.receipt.id); await deny(`/receipts/${fb.receipt.id}`);
        });
        await t.test("foreign receipt edit, confirm and cancel leave records unchanged", () => unchanged(async () => {
            const path = `/receipts/${fb.receipt.id}`; await deny(path, "PATCH", { description: "Unauthorized" }); await deny(`${path}/confirm`, "POST"); await deny(path, "DELETE");
        }));
        await t.test("receipt review rejects foreign category and transaction link injection", () => unchanged(async () => {
            const path = `/receipts/${fa.receipt.id}`; await deny(path, "PATCH", { categoryId: b.categoryId });
            await expect(path, 400, { ...asA, method: "PATCH", body: { transactionId: fb.transaction.id } });
        }));
        await t.test("conversation history, rename and delete isolate owners", () => unchanged(async () => {
            const r = await expect("/ai/conversations", 200, asA); contains(r.body, fa.conversation.id); omits(r.body, fb.conversation.id);
            contains((await expect(`/ai/conversations/${fa.conversation.id}`, 200, asA)).body, a.marker);
            const path = `/ai/conversations/${fb.conversation.id}`; await deny(path); await deny(path, "PATCH", { title: "Unauthorized" }); await deny(path, "DELETE");
        }));
        await t.test("foreign conversation rejected before non-streaming or streaming model call", () => unchanged(async () => {
            for (const path of ["/ai/chat", "/ai/chat/stream"]) await deny(path, "POST", { message: "Synthetic", conversationId: fb.conversation.id });
            assert.equal(model.mock.callCount(), 0);
        }));
        await t.test("expected-account header cannot authenticate or override token owner", async () => {
            await expect("/transactions", 401, { expectedUser: a.id });
            await expect("/transactions", 401, { ...asA, expectedUser: b.id });
            contains((await expect("/transactions", 200, { ...asA, expectedUser: a.id })).body, fa.transaction.id);
        });
        await t.test("stale browser account cannot read, mutate or revoke replacement cookie session", () => unchanged(async () => {
            const cookie = `finpilot_access_token=${b.token}`;
            for (const [path, method, body] of [["/transactions", "GET", undefined], [`/transactions/${fb.transaction.id}`, "PATCH", { description: "Stale tab" }], ["/auth/logout", "POST", undefined], ["/auth/logout-all", "POST", undefined]] as const) {
                const r = await expect(path, 401, { cookie, expectedUser: a.id, method, body }); assert.equal(r.headers.getSetCookie().length, 0);
            }
            await expect("/auth/me", 200, asB);
        }));
        await t.test("own transaction can use global category, preserve currency on patch and delete", async () => {
            const r = await expect("/transactions", 201, { ...asA, method: "POST", body: { amount: "1.00", description: "Own USD fixture", type: "EXPENSE", transactionDate: txDate, currency: "USD", categoryId: global.id } });
            const id = (r.body as { data: { transaction: { id: string } } }).data.transaction.id;
            await expect(`/transactions/${id}`, 200, { ...asA, method: "PATCH", body: { description: "Own update" } });
            assert.equal((await prisma.transaction.findUniqueOrThrow({ where: { id } })).currency, "USD");
            await expect(`/transactions/${id}`, 200, { ...asA, method: "DELETE" });
            assert.equal(await prisma.transaction.count({ where: { id } }), 0);
        });
        await t.test("owner can approve and confirm own signed bank statement", async () => {
            await expect(rowA, 200, { ...asA, method: "PATCH", body: approve });
            await expect(`/imports/${fa.batch.id}/confirm`, 200, { ...asA, method: "POST" });
            const row = await prisma.transactionImport.findUniqueOrThrow({ where: { id: fa.row.id } });
            assert.equal(row.status, "IMPORTED"); assert.ok(row.transactionId);
            assert.equal((await prisma.transaction.findUniqueOrThrow({ where: { id: row.transactionId } })).userId, a.id);
            assert.equal((await prisma.importBatch.findUniqueOrThrow({ where: { id: fb.batch.id } })).status, "REVIEW");
        });
        await t.test("owner can confirm own receipt without modifying foreign receipt", async () => {
            await expect(`/receipts/${fa.receipt.id}/confirm`, 200, { ...asA, method: "POST" });
            const row = await prisma.receiptScan.findUniqueOrThrow({ where: { id: fa.receipt.id } }); assert.ok(row.transactionId);
            assert.equal((await prisma.transaction.findUniqueOrThrow({ where: { id: row.transactionId } })).userId, a.id);
            assert.equal((await prisma.receiptScan.findUniqueOrThrow({ where: { id: fb.receipt.id } })).status, "REVIEW");
        });
        await t.test("identical CSV upload is independent across accounts", async () => {
            const form = () => { const f = new FormData(); f.append("file", new Blob([`date,description,amount,type,currency\n${date},${prefix}-csv,31.25,EXPENSE,INR\n`], { type: "text/csv" }), "synthetic.csv"); return f; };
            const ids: string[] = [];
            for (const o of [a,b]) {
                const r = await expect("/imports/upload", 201, { token: o.token, method: "POST", form: form() });
                const id = (r.body as { data: { batch: { id: string } } }).data.batch.id; ids.push(id);
                await expect(`/imports/${id}/confirm`, 200, { token: o.token, method: "POST" });
                assert.equal(await prisma.transaction.count({ where: { userId: o.id, description: `${prefix}-csv` } }), 1);
            }
            assert.notEqual(ids[0], ids[1]);
        });
        assert.equal(model.mock.callCount(), 0);
    } finally {
        server.closeAllConnections();
        await new Promise<void>(resolve => server.close(() => resolve()));
        try {
            await prisma.user.deleteMany({ where: { id: { in: userIds } } });
            await prisma.category.deleteMany({ where: { id: { in: globalIds } } });
        } finally { await prisma.$disconnect(); }
    }
});
