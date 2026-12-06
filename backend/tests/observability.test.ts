import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer, get, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { createRequestLogger, currentRequestId, markRequestFailure, requestFamily, type RequestLog } from "../src/utils/privacy-log.js";
import { AIUsageBudget, readUsagePolicy } from "../src/lib/ai-usage-policy.js";
import { createUsageMeter, type UsageEvent } from "../src/lib/ai-usage-meter.js";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
type Handler = (req: IncomingMessage, res: ServerResponse) => unknown;
async function harness(handler: Handler, run: (url: string, logs: RequestLog[]) => Promise<void>, sink?: (e: RequestLog) => void) {
    const logs: RequestLog[] = [];
    const logger = createRequestLogger(event => { logs.push(event); sink?.(event); });
    const server = createServer((req, res) => logger(req, res, () => {
        Promise.resolve().then(() => handler(req, res)).catch(() => res.destroy());
    }));
    server.listen(0, "127.0.0.1");
    try {
        await once(server, "listening");
        await run(`http://127.0.0.1:${(server.address() as AddressInfo).port}`, logs);
    } finally {
        server.closeAllConnections();
        await new Promise<void>(resolve => server.close(() => resolve()));
    }
}
async function call(url: string, init?: RequestInit) {
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(5000) });
    return { status: res.status, id: res.headers.get("x-request-id"), body: await res.text() };
}
async function waitLogs(logs: RequestLog[], count: number) {
    for (let i = 0; i < 100 && logs.length < count; i++) await delay(10);
    assert.equal(logs.length, count);
}

test("fixed route families never return raw paths or queries", () => {
    for (const family of ["health", "auth", "transactions", "categories", "budgets", "analytics", "ai", "imports", "receipts"]) {
        assert.equal(requestFamily(`/api/v1/${family}/private-id?secret=private`), family);
    }
    for (const url of [undefined, "/private", "/api/v1/transactionsPrivate", "/api/v1/ai%2fsecret", "/api/v1/secret", "https://private/api/v1/ai"]) assert.equal(requestFamily(url), "other");
    assert.equal(requestFamily("/API/V1/AI?private"), "ai");
});
test("server-generated ID matches header and log; inbound ID ignored", async () => harness((_req, res) => res.end("ok"), async (url, logs) => {
    const incoming = "12345678-1234-4123-8123-123456789012";
    const result = await call(url + "/api/v1/health", { headers: { "x-request-id": incoming } });
    await waitLogs(logs, 1); assert.match(result.id!, uuid); assert.notEqual(result.id, incoming); assert.equal(logs[0].requestId, result.id);
}));
test("normal HTTP response logged exactly once with monotonic duration", async () => harness(async (_req, res) => { await delay(10); res.statusCode = 201; res.end("ok"); }, async (url, logs) => {
    await call(url + "/api/v1/transactions", { method: "POST" }); await waitLogs(logs, 1); await delay(20);
    assert.equal(logs.length, 1); assert.equal(logs[0].statusCode, 201); assert.equal(logs[0].logicalStatus, null); assert.equal(logs[0].outcome, "completed"); assert.equal(logs[0].method, "POST"); assert.ok(logs[0].durationMs >= 0); assert.ok(Number.isFinite(Date.parse(logs[0].timestamp)));
}));
test("early 429 and 400 are observed without needing route dispatch", async () => harness((req, res) => { res.statusCode = req.method === "POST" ? 400 : 429; res.end(); }, async (url, logs) => {
    await call(url + "/api/v1/ai"); await call(url + "/api/v1/imports", { method: "POST" }); await waitLogs(logs, 2);
    assert.deepEqual(logs.map(e => [e.statusCode, e.outcome]), [[429, "rejected"], [400, "rejected"]]);
}));
test("HTTP 500 is failed; unknown route is bounded", async () => harness((_req, res) => { res.statusCode = 500; res.end(); }, async (url, logs) => {
    await call(url + "/private-path"); await waitLogs(logs, 1); assert.equal(logs[0].outcome, "failed"); assert.equal(logs[0].routeFamily, "other");
}));
test("SSE logical 504 is recorded independently of HTTP 200", async () => harness(async (_req, res) => {
    res.setHeader("content-type", "text/event-stream"); res.flushHeaders(); await delay(5); markRequestFailure(504); res.end("event: error\ndata: {}\n\n");
}, async (url, logs) => { const r = await call(url + "/api/v1/ai/chat/stream"); await waitLogs(logs, 1); assert.equal(r.status, 200); assert.equal(logs[0].statusCode, 200); assert.equal(logs[0].logicalStatus, 504); assert.equal(logs[0].outcome, "failed"); }));
test("SSE budget rejection retains HTTP 200 and logical 429", async () => harness((_req, res) => { res.flushHeaders(); markRequestFailure(429); res.end(); }, async (url, logs) => {
    await call(url + "/api/v1/ai/chat/stream"); await waitLogs(logs, 1); assert.equal(logs[0].logicalStatus, 429); assert.equal(logs[0].outcome, "rejected");
}));
test("invalid logical status fails closed; first failure preserved", async () => harness((_req, res) => { markRequestFailure(200); markRequestFailure(429); res.end(); }, async (url, logs) => {
    await call(url); await waitLogs(logs, 1); assert.equal(logs[0].logicalStatus, 500);
}));
test("disconnect before headers does not invent HTTP 200", async () => {
    let entered!: () => void; const ready = new Promise<void>(r => { entered = r; });
    await harness((_req, _res) => { entered(); }, async (url, logs) => {
        const req = get(url + "/api/v1/ai"); req.on("error", () => {}); await ready; req.destroy(); await waitLogs(logs, 1);
        assert.equal(logs[0].statusCode, null); assert.equal(logs[0].outcome, "disconnected");
    });
});
test("disconnect after headers records status but not success", async () => harness((_req, res) => { res.flushHeaders(); }, async (url, logs) => {
    const req = get(url + "/api/v1/ai/chat/stream"); req.on("error", () => {}); const [response] = await once(req, "response") as [IncomingMessage]; response.destroy(); req.destroy(); await waitLogs(logs, 1);
    assert.equal(logs[0].statusCode, 200); assert.equal(logs[0].outcome, "disconnected");
}));
test("overlapping requests retain separate async contexts", async () => harness(async (req, res) => {
    const before = currentRequestId(); await delay(req.url?.endsWith("slow") ? 25 : 1); res.end(JSON.stringify([before, currentRequestId()]));
}, async (url, logs) => {
    const results = await Promise.all([call(url + "/slow"), call(url + "/fast")]); await waitLogs(logs, 2);
    assert.notEqual(results[0].id, results[1].id); for (const r of results) { assert.deepEqual(JSON.parse(r.body), [r.id, r.id]); assert.ok(logs.some(e => e.requestId === r.id)); } assert.equal(currentRequestId(), null);
}));
test("HTTP event excludes private body, query, path, headers and raw error", async () => harness(async (req, res) => {
    for await (const _chunk of req) { /* consume without logging */ } const err = new Error("private-error"); if (err) { res.statusCode = 500; res.end(); }
}, async (url, logs) => {
    await call(url + "/api/v1/transactions/private-id?private-query=secret", { method: "POST", headers: { authorization: "Bearer private-token", cookie: "private-cookie", "x-request-id": "private-request" }, body: "private-body" }); await waitLogs(logs, 1);
    assert.doesNotMatch(JSON.stringify(logs), /private-|secret/); assert.deepEqual(Object.keys(logs[0]).sort(), ["event", "timestamp", "requestId", "method", "routeFamily", "statusCode", "logicalStatus", "outcome", "durationMs"].sort());
}));
test("log sink failure does not change response", async () => harness((_req, res) => res.end("ok"), async (url, logs) => {
    assert.equal((await call(url)).body, "ok"); await waitLogs(logs, 1);
}, () => { throw new Error("synthetic sink failure"); }));
test("AI usage events correlate to HTTP request and keep separate operation ID", async () => {
    const usage: UsageEvent[] = []; const budget = new AIUsageBudget(readUsagePolicy({ NODE_ENV: "test" }, ["model"]));
    await harness(async (_req, res) => {
        const meter = createUsageMeter(budget, "private-user", "copilot_json", "model", e => usage.push(e));
        for (let i = 0; i < 2; i++) await meter.run(new AbortController().signal, async record => { record({ input_tokens: 100, output_tokens: 10, total_tokens: 110 }); });
        res.end();
    }, async (url, logs) => {
        const r = await call(url + "/api/v1/ai/chat"); await waitLogs(logs, 1); assert.equal(usage.length, 2); assert.ok(usage.every(e => e.requestId === r.id)); assert.equal(usage[0].operationId, usage[1].operationId); assert.notEqual(usage[0].operationId, r.id); assert.doesNotMatch(JSON.stringify(usage), /private-user/);
    });
});
test("standalone AI usage has null HTTP correlation", async () => {
    const usage: UsageEvent[] = []; const meter = createUsageMeter(new AIUsageBudget(readUsagePolicy({ NODE_ENV: "test" }, ["model"])), "fixture", "receipt", "model", e => usage.push(e));
    await meter.run(new AbortController().signal, async record => { record({ input_tokens: 100, output_tokens: 10, total_tokens: 110 }); }); assert.equal(usage[0].requestId, null);
});
