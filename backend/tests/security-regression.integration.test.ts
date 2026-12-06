import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";

// Full application, real DB, synthetic users and files, no live model requests.
test("security layers compose through actual FinPilot routes", {
    skip: process.env.FINPILOT_RUN_DB_TESTS !== "1", timeout: 300_000,
}, async t => {
    assert.equal(process.env.NODE_ENV, "test");
    const url = process.env.DATABASE_URL;
    assert.ok(url && url === process.env.FINPILOT_TEST_DATABASE_URL, "Both URLs must point to the disposable test database");
    assert.ok(["postgresql:", "postgres:"].includes(new URL(url).protocol));
    const origin = "http://localhost:3000";
    const hostile = "https://untrusted.example.invalid";
    const secret = randomBytes(32).toString("hex");
    const monitoringToken = randomBytes(32).toString("hex");
    Object.assign(process.env, {
        JWT_SECRET: secret, JWT_EXPIRES_IN: "1d", FRONTEND_URL: origin,
        FINPILOT_MONITORING_TOKEN: monitoringToken,
        OPENAI_API_KEY: "test-only-not-a-real-api-key", TRUST_PROXY_CIDRS: "",
        IMPORT_SOURCE_SECRET: randomBytes(32).toString("hex"), IMPORT_INTEGRITY_SECRET: randomBytes(32).toString("hex"),
    });
    const { prisma } = await import("../src/lib/prisma.js");
    const { default: app } = await import("../src/app.js");
    const { openai } = await import("../src/lib/openai.js");
    const { issueSessionToken } = await import("../src/modules/auth/session-token.js");
    const { AUTH_COOKIE_NAME } = await import("../src/utils/authCookie.js");
    const { default: sharp } = await import("sharp");
    const prefix = `security-regression-${randomUUID()}`;
    const userIds: string[] = [];
    const createMock = t.mock.method(openai.responses, "create", async () => { throw new Error("Unexpected Copilot provider call"); });
    const extraction = {
        isTransactionReceipt: true, amount: "42.35", currency: "INR", date: "2026-12-05",
        merchant: "Synthetic cafe", description: `${prefix} receipt`, type: "EXPENSE", suggestedCategory: null,
        paymentMethod: "UPI", referenceNumber: null, warnings: [],
    };
    let invalidExtraction = true;
    const parseMock = t.mock.method(openai.responses, "parse", async () => ({
        status: "completed", output_parsed: invalidExtraction ? { ...extraction, userId: "foreign" } : extraction,
    }));
    const server = app.listen(0, "127.0.0.1");
    try {
        await once(server, "listening");
        const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
        async function owner(label: string) {
            const user = await prisma.user.create({ data: { name: `Synthetic ${label}`, email: `${prefix}-${label}@example.invalid`, passwordHash: "fixture-not-a-login-password" } });
            userIds.push(user.id);
            const session = issueSessionToken(user.id, secret, 3600);
            await prisma.authSession.create({ data: { id: session.id, userId: user.id, expiresAt: session.expiresAt } });
            return { id: user.id, token: session.token, cookie: `${AUTH_COOKIE_NAME}=${session.token}` };
        }
        const a = await owner("A"); const b = await owner("B"); const quota = await owner("quota");
        const foreign = await prisma.transaction.create({ data: { userId: b.id, amount: "91.23", currency: "INR", type: "EXPENSE", description: `${prefix} private`, transactionDate: new Date("2026-12-05T00:00:00Z") } });
        const conversation = await prisma.aIConversation.create({ data: { userId: b.id, title: "Private synthetic conversation" } });
        type Options = { method?: string; token?: string; cookie?: string; expected?: string; origin?: string | null; body?: unknown; form?: FormData; authorization?: string };
        async function request(path: string, status: number, opts: Options = {}) {
            const headers = new Headers();
            if (opts.origin !== null) headers.set("Origin", opts.origin ?? origin);
            if (opts.token) headers.set("Authorization", `Bearer ${opts.token}`);
            if (opts.authorization) headers.set("Authorization", opts.authorization);
            if (opts.cookie) headers.set("Cookie", opts.cookie);
            if (opts.expected) headers.set("x-finpilot-user-id", opts.expected);
            if (opts.body !== undefined) headers.set("Content-Type", "application/json");
            const r = await fetch(base + path, { method: opts.method ?? "GET", headers,
                ...(opts.form ? { body: opts.form } : opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}), signal: AbortSignal.timeout(60_000) });
            const text = await r.text();
            assert.equal(r.status, status, `${opts.method ?? "GET"} ${path} status`);
            assert.match(r.headers.get("cache-control") ?? "", /\bno-store\b/);
            const body = JSON.parse(text);
            assert.equal(body.success, status < 400);
            return { body, text, headers: r.headers };
        }
        const csv = (filename = `${prefix}-private.csv`) => {
            const f = new FormData(); f.append("file", new Blob([`date,description,amount,type,currency\n2026-12-05,${prefix} import,17.25,EXPENSE,INR\n`], { type: "text/csv" }), filename); return f;
        };
        const image = await sharp({ create: { width: 64, height: 64, channels: 3, background: "white" } }).png().toBuffer();
        const receipt = () => { const f = new FormData(); f.append("file", new Blob([new Uint8Array(image)], { type: "image/png" }), `${prefix}-private.png`); return f; };
        const count = (id: string) => prisma.transaction.count({ where: { userId: id } });
        await t.test("public health and protected route matrix have no-store and reject unauthenticated requests", async () => {
            const health = await request("/health", 200); assert.equal(health.headers.get("x-content-type-options"), "nosniff");
            for (const path of ["/auth/me", "/transactions", "/categories", "/budgets", "/analytics/overview", "/analytics/categories", "/analytics/trends", "/analytics/budgets", "/analytics/recent", "/imports", "/receipts", "/ai/conversations"]) await request(path, 401);
            for (const path of ["/imports/upload", "/receipts/scan", "/ai/chat", "/ai/chat/stream", "/auth/logout-all"]) await request(path, 401, { method: "POST", body: {} });
        });
        await t.test("liveness, real database readiness and machine-only metrics compose", async () => {
            const live = await request("/health/live", 200);
            assert.deepEqual(live.body, { success: true, status: "live" });
            const ready = await request("/health/ready", 200);
            assert.deepEqual(ready.body, { success: true, status: "ready" });
            await request("/health/metrics", 401);
            await request("/health/metrics", 401, { token: a.token });
            await request("/health/metrics", 401, { cookie: a.cookie });
            const response = await fetch(base + "/health/metrics", {
                headers: { Authorization: `Bearer ${monitoringToken}` }, signal: AbortSignal.timeout(10_000),
            });
            assert.equal(response.status, 200);
            assert.match(response.headers.get("cache-control") ?? "", /no-store/);
            const text = await response.text();
            const snapshot = JSON.parse(text);
            assert.equal(snapshot.event, "operational_metrics");
            assert.equal(snapshot.scope, "process_lifetime");
            assert.ok(snapshot.http.byFamily.health.requests >= 3);
            for (const value of [monitoringToken, a.id, b.id, a.token, a.cookie, prefix]) assert.ok(!text.includes(value));
            await request("/auth/me", 401, { authorization: `Bearer ${monitoringToken}` });
        });
        await t.test("CSRF, CORS and malformed bearer cannot bypass cookie authentication", async () => {
            const denied = await request(`/transactions/${foreign.id}`, 403, { method: "DELETE", cookie: b.cookie, origin: hostile });
            assert.notEqual(denied.headers.get("access-control-allow-origin"), hostile);
            await request(`/transactions/${foreign.id}`, 403, { method: "DELETE", cookie: b.cookie, origin: null });
            await request("/auth/me", 401, { cookie: b.cookie, authorization: "Basic invalid" });
            const own = await request(`/transactions/${foreign.id}`, 200, { cookie: b.cookie });
            assert.equal(own.headers.get("access-control-allow-origin"), origin);
            assert.equal(own.headers.get("access-control-allow-credentials"), "true");
            assert.equal(own.body.data.transaction.id, foreign.id);
        });
        await t.test("owner scope and stale account guard compose without modifying foreign data", async () => {
            await request(`/transactions/${foreign.id}`, 404, { token: a.token });
            await request(`/transactions/${foreign.id}`, 404, { token: a.token, method: "PATCH", body: { description: "unauthorized" } });
            await request(`/transactions/${foreign.id}`, 401, { cookie: b.cookie, expected: a.id, method: "DELETE" });
            await request("/auth/logout", 401, { method: "POST", cookie: b.cookie, expected: a.id });
            await request("/auth/me", 200, { cookie: b.cookie, expected: b.id });
            assert.equal((await prisma.transaction.findUniqueOrThrow({ where: { id: foreign.id } })).description, foreign.description);
        });
        await t.test("upload validation, privacy and ownership protect import confirmation", async () => {
            const before = await count(a.id);
            await request("/imports/upload", 400, { method: "POST", token: a.token, form: csv("renamed.pdf") });
            const upload = await request("/imports/upload", 201, { method: "POST", token: a.token, form: csv() });
            const id = upload.body.data.batch.id;
            const batch = await prisma.importBatch.findUniqueOrThrow({ where: { id } });
            assert.equal(batch.filename, "statement.csv");
            assert.equal(batch.userId, a.id);
            await request(`/imports/${id}`, 404, { token: b.token });
            await request(`/imports/${id}/confirm`, 404, { method: "POST", token: b.token });
            assert.equal(await count(a.id), before);
            await request(`/imports/${id}/confirm`, 200, { method: "POST", token: a.token });
            assert.equal(await count(a.id), before + 1);
        });
        await t.test("receipt validation, mocked model output, ownership and explicit confirmation compose", async () => {
            const before = await count(a.id);
            await request("/receipts/scan", 502, { method: "POST", token: a.token, form: receipt() });
            assert.equal(await prisma.receiptScan.count({ where: { userId: a.id } }), 0);
            invalidExtraction = false;
            const scan = await request("/receipts/scan", 201, { method: "POST", token: a.token, form: receipt() });
            const id = scan.body.data.receipt.id;
            assert.equal(scan.body.data.receipt.filename, "receipt.png");
            assert.equal(await count(a.id), before);
            await request(`/receipts/${id}/confirm`, 404, { method: "POST", token: b.token });
            assert.equal(await count(a.id), before);
            await request(`/receipts/${id}/confirm`, 200, { method: "POST", token: a.token });
            assert.equal(await count(a.id), before + 1);
            const repeat = await request("/receipts/scan", 200, { method: "POST", token: a.token, form: receipt() });
            assert.equal(repeat.body.data.receipt.id, id);
            assert.equal(parseMock.mock.callCount(), 2);
        });
        await t.test("foreign AI conversation and stale identity rejected before provider execution", async () => {
            for (const path of ["/ai/chat", "/ai/chat/stream"]) {
                await request(path, 404, { method: "POST", token: a.token, body: { message: "Synthetic", conversationId: conversation.id } });
                await request(path, 401, { method: "POST", cookie: b.cookie, expected: a.id, body: { message: "Synthetic" } });
            }
            assert.equal(createMock.mock.callCount(), 0);
        });
        await t.test("real AI routes share quota and 429 preserves session", async () => {
            // Fresh account; invalid messages cannot invoke the model. Complete within one fixed window.
            const start = performance.now();
            for (let i = 0; i < 10; i++) await request(i % 2 ? "/ai/chat/stream" : "/ai/chat", 400, { method: "POST", token: quota.token, body: { message: "" } });
            assert.ok(performance.now() - start < 55_000, "Test database too slow for the minute-quota scenario; retry on a responsive branch");
            const blocked = await request("/ai/chat/stream", 429, { method: "POST", token: quota.token, body: { message: "" } });
            assert.ok(Number(blocked.headers.get("retry-after")) > 0);
            await request("/auth/me", 200, { token: quota.token });
            await request("/ai/chat", 400, { method: "POST", token: b.token, body: { message: "" } });
            assert.equal(createMock.mock.callCount(), 0);
        });
        await t.test("revoked session cannot reach upload or AI work; independent account remains active", async () => {
            await request("/auth/logout", 200, { method: "POST", token: a.token });
            await request("/auth/me", 401, { token: a.token });
            await request("/imports/upload", 401, { method: "POST", token: a.token, form: csv() });
            await request("/receipts/scan", 401, { method: "POST", token: a.token, form: receipt() });
            await request("/ai/chat/stream", 401, { method: "POST", token: a.token, body: { message: "Synthetic" } });
            await request("/auth/me", 200, { token: b.token });
            assert.equal(createMock.mock.callCount(), 0); assert.equal(parseMock.mock.callCount(), 2);
        });
    } finally {
        server.closeAllConnections();
        await new Promise<void>(resolve => server.close(() => resolve()));
        try { await prisma.user.deleteMany({ where: { id: { in: userIds } } }); }
        finally { await prisma.$disconnect(); }
    }
});
