import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer, get, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { HTTP_FAMILIES, LATENCY_BOUNDS_MS, METRICS_REPORT_INTERVAL_MS, OperationalMetrics, operationalMetrics, startMetricsReporting, type MetricsSnapshot } from "../src/lib/operational-metrics.js";
import { createRequestLogger, markRequestFailure, type RequestLog } from "../src/utils/privacy-log.js";
import { AIUsageBudget, readUsagePolicy, type AIKind } from "../src/lib/ai-usage-policy.js";
import { createUsageMeter } from "../src/lib/ai-usage-meter.js";
import { AppError } from "../src/utils/AppError.js";

function http(overrides: Partial<RequestLog> = {}): RequestLog {
    return { event: "http_request", timestamp: "2026-12-06T00:00:00Z", requestId: "private-request", method: "GET", routeFamily: "analytics", statusCode: 200, logicalStatus: null, outcome: "completed", durationMs: 100, ...overrides };
}
const usage = { input_tokens: 1000, output_tokens: 500, total_tokens: 1500, input_tokens_details: { cached_tokens: 100 } };
const signal = () => new AbortController().signal;
function budget(user = "1", global = "10") {
    return new AIUsageBudget(readUsagePolicy({ NODE_ENV: "test", FINPILOT_AI_USER_DAILY_USD: user, FINPILOT_AI_GLOBAL_DAILY_USD: global }, ["private-model"]));
}
function meter(metrics: OperationalMetrics, kind: AIKind = "copilot_json", b = budget(), user = "private-user") {
    return createUsageMeter(b, user, kind, "private-model", () => {}, metrics);
}
async function harness(metrics: OperationalMetrics, handler: (req: IncomingMessage, res: ServerResponse) => void, run: (url: string) => Promise<void>, sink = (_event: RequestLog) => {}) {
    const logger = createRequestLogger(sink, metrics);
    const server = createServer((req, res) => logger(req, res, () => handler(req, res)));
    server.listen(0, "127.0.0.1");
    try {
        await once(server, "listening");
        await run(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
    } finally {
        server.closeAllConnections();
        await new Promise<void>(resolve => server.close(() => resolve()));
    }
}
async function call(url: string) { const r = await fetch(url, { signal: AbortSignal.timeout(5000) }); await r.text(); return r.status; }
async function waitCount(m: OperationalMetrics, n: number) {
    for (let i = 0; i < 100 && m.snapshot().http.total.requests < n; i++) await delay(10);
    assert.equal(m.snapshot().http.total.requests, n);
}

test("empty snapshot is serializable with fixed labels and undefined rates/percentiles", () => {
    const s = new OperationalMetrics(() => 0).snapshot();
    assert.equal(s.event, "operational_metrics"); assert.equal(s.version, 1); assert.equal(s.scope, "process_lifetime");
    assert.deepEqual(Object.keys(s.http.byFamily), [...HTTP_FAMILIES]); assert.deepEqual(Object.keys(s.ai.byKind), ["copilot_json", "copilot_stream", "receipt"]);
    assert.equal(s.http.total.requests, 0); assert.equal(s.http.total.failureRatePercent, null); assert.equal(s.http.total.meanLatencyMs, null); assert.equal(s.http.total.p95UpperMs, null); assert.equal(s.http.total.lifetimeRequestsPerSecond, null); assert.equal(s.ai.total.inputTokens, "0"); assert.doesNotThrow(() => JSON.stringify(s));
});
test("HTTP counts aggregate globally and by fixed family", () => {
    const m = new OperationalMetrics(); m.recordHttp(http()); m.recordHttp(http({ routeFamily: "auth" })); m.recordHttp(http({ routeFamily: "analytics", statusCode: 401, outcome: "rejected" }));
    const s = m.snapshot().http; assert.equal(s.total.requests, 3); assert.equal(s.total.completed, 2); assert.equal(s.total.rejected, 1); assert.equal(s.byFamily.analytics.requests, 2); assert.equal(s.byFamily.auth.requests, 1);
});
test("rates use finished requests for failures/rejections and all lifecycles for disconnects", () => {
    const m = new OperationalMetrics(); m.recordHttp(http()); m.recordHttp(http({ statusCode: 500, outcome: "failed" })); m.recordHttp(http({ statusCode: 429, outcome: "rejected" })); m.recordHttp(http({ statusCode: null, outcome: "disconnected" }));
    const s = m.snapshot().http.total; assert.equal(s.failureRatePercent, 33.33); assert.equal(s.rejectionRatePercent, 33.33); assert.equal(s.disconnectRatePercent, 25); assert.equal(s.requests, s.completed + s.rejected + s.failed + s.disconnected);
});
test("logical SSE status takes precedence over HTTP status; disconnect not a status failure", () => {
    const m = new OperationalMetrics(); m.recordHttp(http({ logicalStatus: 504, outcome: "failed" })); m.recordHttp(http({ logicalStatus: 429, outcome: "rejected" })); m.recordHttp(http({ statusCode: 503, outcome: "failed" })); m.recordHttp(http({ logicalStatus: 504, outcome: "disconnected" }));
    const s = m.snapshot().http.total; assert.equal(s.effective504, 1); assert.equal(s.effective429, 1); assert.equal(s.effective503, 1); assert.equal(s.failed, 2);
});
test("monotonic lifetime throughput uses elapsed time rather than reporting interval", () => {
    let now = 1000; const m = new OperationalMetrics(() => now); for (let i = 0; i < 10; i++) m.recordHttp(http()); now += 5000;
    const s = m.snapshot(); assert.equal(s.uptimeSeconds, 5); assert.equal(s.http.total.lifetimeRequestsPerSecond, 2); now += 5000; assert.equal(m.snapshot().http.total.lifetimeRequestsPerSecond, 1);
});
test("histogram buckets include upper boundaries and overflow exactly once", () => {
    const m = new OperationalMetrics(); for (const durationMs of [0, ...LATENCY_BOUNDS_MS, 120001]) m.recordHttp(http({ durationMs }));
    const s = m.snapshot(); assert.deepEqual(s.http.total.latencyBuckets, [2, ...Array(LATENCY_BOUNDS_MS.length).fill(1)]); assert.equal(s.http.total.latencyBuckets.reduce((a,b) => a+b,0), s.http.total.requests);
});
test("mean and nearest-rank percentile upper bounds are correct", () => {
    const m = new OperationalMetrics(); for (const durationMs of [...Array(18).fill(100), 251, 1001]) m.recordHttp(http({ durationMs }));
    const s = m.snapshot().http.total; assert.equal(s.meanLatencyMs, 152.6); assert.equal(s.p50UpperMs, 100); assert.equal(s.p95UpperMs, 500); assert.equal(s.p99UpperMs, 2500);
});
test("overflow percentile is null rather than a fabricated bound", () => {
    const m = new OperationalMetrics(); m.recordHttp(http({ durationMs: 180000 })); const s = m.snapshot().http.total; assert.equal(s.p50UpperMs, null); assert.equal(s.p95UpperMs, null); assert.equal(s.p99UpperMs, null); assert.equal(s.latencyBuckets.at(-1), 1); assert.equal(s.meanLatencyMs, 180000);
});
test("unknown routes collapse to other and invalid durations are ignored", () => {
    const m = new OperationalMetrics(); for (let i=0;i<1000;i++) m.recordHttp(http({ routeFamily: `private-${i}` })); for (const durationMs of [-1, Infinity, NaN]) m.recordHttp(http({ durationMs }));
    const s = m.snapshot(); assert.equal(s.http.total.requests, 1000); assert.equal(s.http.byFamily.other.requests, 1000); assert.equal(Object.keys(s.http.byFamily).length, 10); assert.doesNotMatch(JSON.stringify(s), /private-/);
});
test("snapshots are detached cumulative copies with stable instance identity", () => {
    const m = new OperationalMetrics(); m.recordHttp(http()); const s = m.snapshot(); s.http.total.latencyBuckets.fill(999); s.latencyBoundsMs.fill(999); s.http.byFamily.analytics.requests = 999;
    const next = m.snapshot(); assert.equal(next.instanceId, s.instanceId); assert.equal(next.startedAt, s.startedAt); assert.equal(next.http.byFamily.analytics.requests, 1); assert.equal(next.http.total.latencyBuckets.reduce((a,b)=>a+b,0),1); assert.deepEqual(next.latencyBoundsMs, [...LATENCY_BOUNDS_MS]); assert.notEqual(new OperationalMetrics().snapshot().instanceId, s.instanceId);
});
test("reported AI usage sums exact tokens and micro-USD across kinds and rounds", async () => {
    const m = new OperationalMetrics(); const b = budget(); for (const kind of ["copilot_json", "copilot_stream", "receipt"] as const) await meter(m,kind,b).run(signal(),async record=>record(usage));
    const s = m.snapshot().ai; assert.equal(s.total.settledRounds,3); assert.equal(s.total.reportedRounds,3); assert.equal(s.total.inputTokens,"3000"); assert.equal(s.total.outputTokens,"1500"); assert.equal(s.total.cachedInputTokens,"300"); assert.equal(s.total.cachedInputKnownRounds,3); assert.equal(s.total.estimatedCostMicrousd,"3600"); assert.equal(s.total.budgetChargeMicrousd,"3600"); assert.equal(s.byKind.receipt.settledRounds,1);
});
test("unknown usage retains reservation separately from reported cost", async () => {
    const m = new OperationalMetrics(); const a = meter(m,"receipt"); await a.run(signal(),async record=>record(usage)); await a.run(signal(),async()=>{});
    const s = m.snapshot().ai.total; assert.equal(s.settledRounds,2); assert.equal(s.reportedRounds,1); assert.equal(s.reservationRounds,1); assert.equal(s.inputTokens,"1000"); assert.equal(s.estimatedCostMicrousd,"1200"); assert.equal(s.unknownUsageChargeMicrousd,"15508"); assert.equal(s.budgetChargeMicrousd,"16708");
});
test("unknown cached usage is not counted as a known zero", async () => {
    const m = new OperationalMetrics(); const a = meter(m); await a.run(signal(),async record=>record({...usage,input_tokens_details:undefined})); await a.run(signal(),async record=>record({...usage,input_tokens_details:{cached_tokens:0}}));
    const s = m.snapshot().ai.total; assert.equal(s.reportedRounds,2); assert.equal(s.cachedInputKnownRounds,1); assert.equal(s.cachedInputTokens,"0");
});
test("thrown rounds retain reported terminal usage or conservative charge", async () => {
    const m = new OperationalMetrics(); const a = meter(m,"copilot_stream"); await assert.rejects(a.run(signal(),async record=>{record(usage);throw Error("private-error");})); await assert.rejects(a.run(signal(),async()=>{throw Error("private-error");}));
    const s = m.snapshot().ai.total; assert.equal(s.threwRounds,2); assert.equal(s.returnedRounds,0); assert.equal(s.reportedRounds,1); assert.equal(s.reservationRounds,1); assert.equal(s.estimatedCostMicrousd,"1200"); assert.equal(s.budgetChargeMicrousd,"107978");
});
test("large valid token counts remain exact and reservation overruns are visible", async () => {
    const m = new OperationalMetrics(); const a = meter(m); const n = Number.MAX_SAFE_INTEGER; await a.run(signal(),async record=>record({input_tokens:n,output_tokens:0,total_tokens:n}));
    const s = m.snapshot().ai.total; assert.equal(s.inputTokens,String(n)); assert.equal(s.estimatedCostMicrousd,((BigInt(n)*400000n+999999n)/1000000n).toString()); assert.equal(s.reservationExceededRounds,1);
});
test("per-user budget denial increments admission metric without provider round", async () => {
    const m = new OperationalMetrics(); const a = meter(m,"receipt",budget("0.000001")); let calls=0; await assert.rejects(a.run(signal(),async()=>{calls++;}),e=>e instanceof AppError&&e.statusCode===429);
    const s=m.snapshot().ai; assert.equal(calls,0); assert.equal(s.total.userBudgetDenials,1); assert.equal(s.byKind.receipt.userBudgetDenials,1); assert.equal(s.total.settledRounds,0); assert.equal(s.total.budgetChargeMicrousd,"0");
});
test("service budget denial is separate from user denial and settled usage", async () => {
    const m = new OperationalMetrics(); const b=budget("0.106778","0.106778"); await meter(m,"copilot_json",b,"a").run(signal(),async()=>{}); await assert.rejects(meter(m,"receipt",b,"b").run(signal(),async()=>assert.fail()),e=>e instanceof AppError&&e.statusCode===503);
    const s=m.snapshot().ai; assert.equal(s.total.serviceAdmissionDenials,1); assert.equal(s.byKind.receipt.serviceAdmissionDenials,1); assert.equal(s.total.userBudgetDenials,0); assert.equal(s.total.settledRounds,1);
});
test("pre-aborted request is neither a settled round nor an admission denial", async () => {
    const m=new OperationalMetrics(); const c=new AbortController(); c.abort(); await assert.rejects(meter(m).run(c.signal,async()=>assert.fail()),e=>e instanceof AppError&&e.statusCode===499); const s=m.snapshot().ai.total; assert.equal(s.settledRounds+s.userBudgetDenials+s.serviceAdmissionDenials,0);
});
test("native HTTP logger records early errors and logical SSE errors exactly once", async () => {
    const m=new OperationalMetrics(); await harness(m,(req,res)=>{if(req.url?.includes("stream")){res.flushHeaders();markRequestFailure(504);}else res.statusCode=429;res.end();},async url=>{assert.equal(await call(url+"/api/v1/ai/chat/stream"),200);assert.equal(await call(url+"/api/v1/imports"),429);await waitCount(m,2);await delay(20);const s=m.snapshot().http;assert.equal(s.total.requests,2);assert.equal(s.byFamily.ai.failed,1);assert.equal(s.byFamily.ai.effective504,1);assert.equal(s.byFamily.imports.rejected,1);});
});
test("native disconnect counts one lifecycle without inventing failure", async () => {
    const m=new OperationalMetrics(); let ready!:()=>void; const entered=new Promise<void>(r=>{ready=r;}); await harness(m,()=>ready(),async url=>{const req=get(url+"/api/v1/ai");req.on("error",()=>{});await entered;req.destroy();await waitCount(m,1);const s=m.snapshot().http.total;assert.equal(s.disconnected,1);assert.equal(s.failed,0);assert.equal(s.failureRatePercent,null);});
});
test("metrics remain available when log sinks throw; snapshot excludes private data", async () => {
    const m=new OperationalMetrics(); const a=createUsageMeter(budget(),"private-user","receipt","private-model",()=>{throw Error("private-sink");},m); await a.run(signal(),async record=>record(usage));
    await harness(m,(_req,res)=>res.end("ok"),async url=>{assert.equal(await call(url+"/api/v1/transactions/private-id?private-query=1"),200);await waitCount(m,1);},()=>{throw Error("private-sink");}); const s=m.snapshot(); assert.equal(s.ai.total.settledRounds,1);assert.equal(s.http.total.requests,1);assert.doesNotMatch(JSON.stringify(s),/private-|operationId|requestId|"model"/);
});
test("metric collector failures cannot change HTTP or provider result or original denial", async () => {
    const m=new OperationalMetrics(); m.recordHttp=()=>{throw Error("metrics");};m.recordAIUsage=()=>{throw Error("metrics");};m.recordAIAdmissionDenial=()=>{throw Error("metrics");};
    await harness(m,(_req,res)=>res.end("ok"),async url=>assert.equal(await call(url),200)); assert.equal(await meter(m).run(signal(),async()=>"ok"),"ok"); await assert.rejects(meter(m,"receipt",budget("0.000001")).run(signal(),async()=>assert.fail()),e=>e instanceof AppError&&e.statusCode===429);
});
test("default instrumentation shares the process collector", async () => {
    const before=operationalMetrics.snapshot(); const a=createUsageMeter(budget(),"fixture","receipt","private-model",()=>{}); await a.run(signal(),async record=>record(usage));
    const logger=createRequestLogger(()=>{}); const server=createServer((req,res)=>logger(req,res,()=>res.end())); server.listen(0,"127.0.0.1"); try {await once(server,"listening");await call(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1/health`);await waitCount(operationalMetrics,before.http.total.requests+1);assert.equal(operationalMetrics.snapshot().ai.total.settledRounds,before.ai.total.settledRounds+1);}finally{server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));}
});
test("reporter emits cumulative snapshots, survives sink failure and stops", async () => {
    const m=new OperationalMetrics(); let attempts=0; const snapshots:MetricsSnapshot[]=[]; assert.equal(METRICS_REPORT_INTERVAL_MS,60000); assert.throws(()=>startMetricsReporting(m,()=>{},0),RangeError);
    const stop=startMetricsReporting(m,s=>{attempts++;if(attempts===1)throw Error("sink");snapshots.push(s);},10);
    try {m.recordHttp(http());for(let i=0;i<100&&snapshots.length<2;i++)await delay(10);assert.ok(snapshots.length>=2);assert.ok(snapshots.every(s=>s.http.total.requests===1));}finally{stop();} const n=attempts;await delay(35);assert.equal(attempts,n);
});
