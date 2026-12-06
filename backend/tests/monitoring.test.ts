import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer, request, type IncomingMessage } from "node:http";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { createMonitoringHandlers, createReadinessProbe, readMonitoringToken, READINESS_CACHE_MS, READINESS_TIMEOUT_MS } from "../src/lib/monitoring.js";
import { OperationalMetrics } from "../src/lib/operational-metrics.js";
import { createRequestLogger, type RequestLog } from "../src/utils/privacy-log.js";

const token = "ab".repeat(32);
function deferred() {
    let resolve!: () => void; let reject!: (error: Error) => void;
    const promise = new Promise<void>((ok, fail) => { resolve = ok; reject = fail; });
    return { promise, resolve, reject };
}

test("monitoring disabled when token absent or empty", () => {
    assert.equal(readMonitoringToken(undefined), undefined); assert.equal(readMonitoringToken(""), undefined);
});
test("token requires exactly 64 lowercase hexadecimal characters; invalid config never echoed", () => {
    assert.equal(readMonitoringToken(token), token);
    for (const value of ["private-secret", "a".repeat(63), "a".repeat(65), token.toUpperCase(), token + "\n", " " + token, "z".repeat(64)]) {
        assert.throws(() => readMonitoringToken(value), e => e instanceof Error && /Invalid FINPILOT_MONITORING_TOKEN/.test(e.message) && !e.message.includes(value));
    }
});
test("readiness timing defaults and invalid timing", () => {
    assert.equal(READINESS_TIMEOUT_MS, 3000); assert.equal(READINESS_CACHE_MS, 5000);
    for (const n of [0, -1, Infinity, NaN, 1.5, 2147483648]) assert.throws(() => createReadinessProbe(async () => {}, n), /timing/);
    assert.throws(() => createReadinessProbe(async () => {}, 100, -1), /timing/);
});
test("probe is lazy and successful result cached using monotonic clock", async () => {
    let now = 0, calls = 0; const probe = createReadinessProbe(async () => { calls++; }, 1000, 5000, () => now);
    assert.equal(calls, 0); assert.equal(await probe(), true); assert.equal(calls, 1);
    now = 4999; assert.equal(await probe(), true); assert.equal(calls, 1);
    now = 5000; assert.equal(await probe(), true); assert.equal(calls, 2);
});
test("concurrent probes share one underlying operation", async () => {
    const work = deferred(); let calls = 0;
    const probe = createReadinessProbe(() => { calls++; return work.promise; }, 1000, 0);
    const first = probe(); const rest = Array.from({ length: 20 }, () => probe());
    assert.ok(rest.every(p => p === first)); work.resolve();
    assert.ok((await Promise.all([first, ...rest])).every(Boolean)); assert.equal(calls, 1);
});
test("rejection cached and recovery checked after expiry", async () => {
    let now = 0, calls = 0; const probe = createReadinessProbe(async () => { if (++calls === 1) throw new Error("private-db-url"); }, 1000, 5000, () => now);
    assert.equal(await probe(), false); assert.equal(await probe(), false); assert.equal(calls, 1);
    now = 5000; assert.equal(await probe(), true); assert.equal(calls, 2);
});
test("synchronous check throw fails closed", async () => {
    assert.equal(await createReadinessProbe(() => { throw new Error("private-db-error"); })(), false);
});
test("lazy PromiseLike check is assimilated", async () => {
    let called = false; const promise = { then: (...args: Parameters<Promise<void>["then"]>) => { called = true; return Promise.resolve().then(...args); } } as PromiseLike<unknown>;
    assert.equal(await createReadinessProbe(() => promise)(), true); assert.equal(called, true);
});
test("timeout returns false and retains single-flight slot even after cache expiry", async () => {
    let now = 0, calls = 0; const work = deferred();
    const probe = createReadinessProbe(() => { calls++; return work.promise; }, 15, 5, () => now);
    assert.equal(await probe(), false); now = 100;
    assert.equal(await probe(), false); assert.equal(calls, 1);
    work.resolve(); await delay(0); assert.equal(await probe(), true); assert.equal(calls, 2);
});
test("late success does not turn timed-out cached result into ready", async () => {
    let now = 0, calls = 0; const work = deferred(); const probe = createReadinessProbe(() => { calls++; return work.promise; }, 15, 5000, () => now);
    assert.equal(await probe(), false); work.resolve(); await delay(0);
    assert.equal(await probe(), false); assert.equal(calls, 1); now = 5000; assert.equal(await probe(), true); assert.equal(calls, 2);
});
test("late rejection is handled and a subsequent probe can recover", async () => {
    const work = deferred(); let calls = 0;
    const probe = createReadinessProbe(() => ++calls === 1 ? work.promise : Promise.resolve(), 15, 0);
    assert.equal(await probe(), false); work.reject(new Error("private late failure")); await delay(0);
    assert.equal(await probe(), true); assert.equal(calls, 2);
});

async function harness(options: { token?: string; probe?: () => Promise<boolean>; snapshot?: () => ReturnType<OperationalMetrics["snapshot"]> },
    run: (base: string, logs: RequestLog[], metrics: OperationalMetrics) => Promise<void>) {
    const metrics = new OperationalMetrics(); const logs: RequestLog[] = [];
    const handlers = createMonitoringHandlers(options.probe ?? (async () => true), options.token, options.snapshot ?? (() => metrics.snapshot()));
    const logger = createRequestLogger(e => logs.push(e), metrics);
    const server = createServer((req, res) => logger(req, res, () => {
        const path = new URL(req.url ?? "/", "http://localhost").pathname;
        if (path === "/api/v1/health/live") handlers.live(req, res);
        else if (path === "/api/v1/health/ready") void handlers.ready(req, res);
        else if (path === "/api/v1/health/metrics") handlers.metrics(req, res);
        else { res.statusCode = 404; res.end(); }
    }));
    server.listen(0, "127.0.0.1");
    try { await once(server, "listening"); await run(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1/health`, logs, metrics); }
    finally { server.closeAllConnections(); await new Promise<void>(r => server.close(() => r())); }
}
async function call(url: string, status: number, headers: Record<string, string> = {}) {
    const response = await fetch(url, { headers, signal: AbortSignal.timeout(5000) });
    assert.equal(response.status, status); assert.equal(response.headers.get("cache-control"), "no-store");
    assert.match(response.headers.get("x-request-id") ?? "", /^[0-9a-f-]{36}$/);
    const text = await response.text(); return { body: JSON.parse(text), text, headers: response.headers };
}

test("liveness does not invoke database or metrics callbacks", async () => {
    let calls = 0; await harness({ probe: async () => { calls++; throw new Error("db"); }, snapshot: () => { calls++; throw new Error("metrics"); } }, async base => {
        assert.deepEqual((await call(base + "/live", 200)).body, { success: true, status: "live" }); assert.equal(calls, 0);
    });
});
test("readiness success has minimal no-store body", () => harness({}, async base => {
    assert.deepEqual((await call(base + "/ready", 200)).body, { success: true, status: "ready" });
}));
test("readiness failure is 503 while liveness stays 200", () => harness({ probe: async () => false }, async base => {
    assert.deepEqual((await call(base + "/ready", 503)).body, { success: false, status: "not_ready" }); await call(base + "/live", 200);
}));
test("unexpected probe rejection cannot expose connection details", () => harness({ probe: async () => { throw new Error("postgresql://private:password@host/db"); } }, async base => {
    const result = await call(base + "/ready", 503); assert.deepEqual(result.body, { success: false, status: "not_ready" }); assert.doesNotMatch(result.text, /postgresql|password|host/);
}));
test("disabled metrics returns 404 even with a valid-format token", () => harness({}, async base => {
    await call(base + "/metrics", 404); await call(base + "/metrics", 404, { Authorization: `Bearer ${token}` });
}));
test("missing, wrong, malformed, session and query credentials cannot access metrics", () => harness({ token }, async base => {
    for (const headers of [{}, { Authorization: "Basic " + token }, { Authorization: "Bearer wrong" }, { Authorization: "Bearer " + "cd".repeat(32) }, { Authorization: "Bearer " + token.toUpperCase() }, { Authorization: "Bearer a.b.c" }, { Cookie: "finpilot_access_token=" + token }]) {
        const result = await call(base + "/metrics", 401, headers as Record<string, string>); assert.equal(result.headers.get("www-authenticate"), 'Bearer realm="finpilot-monitoring"'); assert.doesNotMatch(result.text, /operational_metrics/);
    }
    await call(base + "/metrics?token=" + token, 401);
}));
test("duplicate Authorization headers rejected even when first is correct", () => harness({ token }, async base => {
    const status = await new Promise<number>((resolve, reject) => {
        const req = request(base + "/metrics", { headers: ["Host", new URL(base).host, "Authorization", "Bearer " + token, "Authorization", "Bearer wrong"] }, (res: IncomingMessage) => { res.resume(); res.once("end", () => resolve(res.statusCode!)); });
        req.once("error", reject); req.end();
    }); assert.equal(status, 401);
}));
test("authorized snapshot is cumulative, privacy-safe and uses exact token comparison", () => harness({ token }, async (base, logs) => {
    await call(base + "/live?private-query=secret", 200);
    const result = await call(base + "/metrics", 200, { Authorization: `bearer ${token}` });
    assert.equal(result.body.event, "operational_metrics"); assert.equal(result.body.scope, "process_lifetime"); assert.equal(result.body.http.byFamily.health.requests, 1);
    assert.ok(!result.text.includes(token)); assert.doesNotMatch(result.text, /private-query|secret/);
    assert.ok(!JSON.stringify(logs).includes(token));
}));
test("unauthorized access never builds a snapshot", async () => {
    let calls = 0; await harness({ token, snapshot: () => { calls++; return new OperationalMetrics().snapshot(); } }, async base => {
        await call(base + "/metrics", 401); assert.equal(calls, 0); await call(base + "/metrics", 200, { Authorization: "Bearer " + token }); assert.equal(calls, 1);
    });
});
test("snapshot failure returns safe 503", () => harness({ token, snapshot: () => { throw new Error("private internal error"); } }, async base => {
    const result = await call(base + "/metrics", 503, { Authorization: "Bearer " + token }); assert.deepEqual(result.body, { success: false, message: "Metrics unavailable" });
}));
test("monitoring requests count in health family with correct outcomes", () => harness({ token, probe: async () => false }, async (base, logs, metrics) => {
    await call(base + "/live", 200); await call(base + "/ready", 503); await call(base + "/metrics", 401);
    assert.deepEqual(logs.map(l => [l.routeFamily, l.outcome]), [["health", "completed"], ["health", "failed"], ["health", "rejected"]]);
    assert.equal(metrics.snapshot().http.byFamily.health.requests, 3);
}));
