import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import type { RequestLog } from "../utils/privacy-log.js";
import type { UsageEvent } from "./ai-usage-meter.js";
import type { AIKind } from "./ai-usage-policy.js";

export const HTTP_FAMILIES = Object.freeze(["health", "auth", "transactions", "categories", "budgets", "analytics", "ai", "imports", "receipts", "other"] as const);
const AI_KINDS = Object.freeze(["copilot_json", "copilot_stream", "receipt"] as const);
export const LATENCY_BOUNDS_MS = Object.freeze([10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000, 30000, 60000, 120000]);
type Family = typeof HTTP_FAMILIES[number];
const OUTCOMES = ["completed", "rejected", "failed", "disconnected"] as const;

function httpCounter() {
    return {
        requests: 0, completed: 0, rejected: 0, failed: 0, disconnected: 0,
        effective429: 0, effective503: 0, effective504: 0,
        durationSumMs: 0, latencyBuckets: Array<number>(LATENCY_BOUNDS_MS.length + 1).fill(0)
    };
}
function aiCounter() {
    return {
        settledRounds: 0, returnedRounds: 0, threwRounds: 0, reportedRounds: 0, reservationRounds: 0,
        cachedInputKnownRounds: 0, inputTokens: 0n, outputTokens: 0n, cachedInputTokens: 0n,
        estimatedCostMicrousd: 0n, budgetChargeMicrousd: 0n, unknownUsageChargeMicrousd: 0n,
        reservationExceededRounds: 0, userBudgetDenials: 0, serviceAdmissionDenials: 0
    };
}
type HttpCounter = ReturnType<typeof httpCounter>;
type AICounter = ReturnType<typeof aiCounter>;
function rounded(n: number): number { return Math.round(n * 100) / 100; }
function percentileUpperBound(c: HttpCounter, fraction: number): number | null {
    if (!c.requests) return null;
    const rank = Math.ceil(c.requests * fraction);
    let cumulative = 0;
    for (let i = 0; i < LATENCY_BOUNDS_MS.length; i++) {
        cumulative += c.latencyBuckets[i];
        if (cumulative >= rank) return LATENCY_BOUNDS_MS[i];
    }
    // Overflow is unbounded; never invent an upper bound.
    return null;
}
function httpSnapshot(c: HttpCounter, elapsedSeconds: number) {
    const { durationSumMs, latencyBuckets, ...counts } = c;
    const finished = c.requests - c.disconnected;
    return {
        ...counts,
        lifetimeRequestsPerSecond: elapsedSeconds > 0 ? rounded(c.requests / elapsedSeconds) : null,
        failureRatePercent: finished ? rounded(100 * c.failed / finished) : null,
        rejectionRatePercent: finished ? rounded(100 * c.rejected / finished) : null,
        disconnectRatePercent: c.requests ? rounded(100 * c.disconnected / c.requests) : null,
        meanLatencyMs: c.requests ? rounded(durationSumMs / c.requests) : null,
        p50UpperMs: percentileUpperBound(c, 0.5), p95UpperMs: percentileUpperBound(c, 0.95), p99UpperMs: percentileUpperBound(c, 0.99),
        latencyBuckets: [...latencyBuckets],
    };
}
function aiSnapshot(c: AICounter) {
    const { inputTokens, outputTokens, cachedInputTokens, estimatedCostMicrousd, budgetChargeMicrousd, unknownUsageChargeMicrousd, ...counts } = c;
    return {
        ...counts, inputTokens: inputTokens.toString(), outputTokens: outputTokens.toString(), cachedInputTokens: cachedInputTokens.toString(),
        estimatedCostMicrousd: estimatedCostMicrousd.toString(), budgetChargeMicrousd: budgetChargeMicrousd.toString(), unknownUsageChargeMicrousd: unknownUsageChargeMicrousd.toString()
    };
}

/** Cumulative, process-local operational telemetry. Fixed labels, no event history,
 * user identifiers, model names, request IDs or arbitrary input in snapshots. */
export class OperationalMetrics {
    private readonly instanceId = randomUUID();
    private readonly startedAt = new Date().toISOString();
    private readonly startedMs: number;
    private readonly httpTotal = httpCounter();
    private readonly http = new Map(HTTP_FAMILIES.map(f => [f, httpCounter()]));
    private readonly aiTotal = aiCounter();
    private readonly ai = new Map(AI_KINDS.map(k => [k, aiCounter()]));
    constructor(private readonly clock: () => number = () => performance.now()) {
        this.startedMs = clock();
    }
    recordHttp(event: RequestLog): void {
        if (!OUTCOMES.includes(event.outcome) || !Number.isFinite(event.durationMs) || event.durationMs < 0) return;
        const family = this.http.get(event.routeFamily as Family) ?? this.http.get("other")!;
        const bucket = LATENCY_BOUNDS_MS.findIndex(bound => event.durationMs <= bound);
        for (const c of [this.httpTotal, family]) {
            c.requests++;
            c[event.outcome]++;
            c.durationSumMs += event.durationMs;
            c.latencyBuckets[bucket < 0 ? LATENCY_BOUNDS_MS.length : bucket]++;
            if (event.outcome !== "disconnected") {
                const effective = event.logicalStatus ?? event.statusCode;
                if (effective === 429) c.effective429++;
                if (effective === 503) c.effective503++;
                if (effective === 504) c.effective504++;
            }
        }
    }
    recordAIUsage(event: UsageEvent): void {
        const kind = this.ai.get(event.kind);
        if (!kind) return;
        // The only producer is the settled usage meter, which validates provider
        // counts and calculates integer micro-USD. Convert before mutating counters.
        const reported = event.usageSource === "reported";
        const input = BigInt(event.inputTokens ?? 0), output = BigInt(event.outputTokens ?? 0), cached = BigInt(event.cachedInputTokens ?? 0);
        const estimate = BigInt(event.estimatedCostMicrousd ?? "0"), charge = BigInt(event.budgetChargeMicrousd);
        for (const c of [this.aiTotal, kind]) {
            c.settledRounds++;
            if (event.result === "returned") c.returnedRounds++; else c.threwRounds++;
            if (reported) {
                c.reportedRounds++;
                c.inputTokens += input; c.outputTokens += output;
                c.estimatedCostMicrousd += estimate;
                if (event.cachedInputTokens !== null) { c.cachedInputKnownRounds++; c.cachedInputTokens += cached; }
            } else {
                c.reservationRounds++;
                c.unknownUsageChargeMicrousd += charge;
            }
            c.budgetChargeMicrousd += charge;
            if (event.reservationExceeded) c.reservationExceededRounds++;
        }
    }
    recordAIAdmissionDenial(kind: AIKind, status: number): void {
        const counter = this.ai.get(kind);
        if (!counter) return;
        for (const c of [this.aiTotal, counter]) {
            if (status === 429) c.userBudgetDenials++;
            if (status === 503) c.serviceAdmissionDenials++;
        }
    }
    snapshot() {
        const elapsedSeconds = Math.max(0, (this.clock() - this.startedMs) / 1000);
        return {
            event: "operational_metrics" as const, version: 1, instanceId: this.instanceId,
            startedAt: this.startedAt, timestamp: new Date().toISOString(), uptimeSeconds: rounded(elapsedSeconds),
            scope: "process_lifetime" as const,
            latencyBoundsMs: [...LATENCY_BOUNDS_MS],
            http: { total: httpSnapshot(this.httpTotal, elapsedSeconds), byFamily: Object.fromEntries(HTTP_FAMILIES.map(f => [f, httpSnapshot(this.http.get(f)!, elapsedSeconds)])) },
            ai: { total: aiSnapshot(this.aiTotal), byKind: Object.fromEntries(AI_KINDS.map(k => [k, aiSnapshot(this.ai.get(k)!)])) },
        };
    }
}
export type MetricsSnapshot = ReturnType<OperationalMetrics["snapshot"]>;
export const operationalMetrics = new OperationalMetrics();
export const METRICS_REPORT_INTERVAL_MS = 60_000;

/** One timer per listening server. No timer is started by importing app.ts. */
export function startMetricsReporting(metrics = operationalMetrics,
    sink: (snapshot: MetricsSnapshot) => void = snapshot => console.info(JSON.stringify(snapshot)),
    intervalMs = METRICS_REPORT_INTERVAL_MS): () => void {
    if (!Number.isSafeInteger(intervalMs) || intervalMs < 1 || intervalMs > 2_147_483_647) throw new RangeError("Invalid metrics reporting interval");
    const timer = setInterval(() => {
        try { sink(metrics.snapshot()); } catch { /* telemetry must not interrupt the server */ }
    }, intervalMs);
    timer.unref();
    return () => clearInterval(timer);
}
