import { timingSafeEqual } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { performance } from "node:perf_hooks";
import { operationalMetrics, type MetricsSnapshot } from "./operational-metrics.js";

export const READINESS_TIMEOUT_MS = 3_000;
export const READINESS_CACHE_MS = 5_000;

/** A separate machine credential, never a user session or a URL parameter. */
export function readMonitoringToken(value: string | undefined): string | undefined {
    if (value === undefined || value === "") return undefined;
    if (value.length !== 64 || !/^[0-9a-f]{64}$/.test(value)) throw new Error("Invalid FINPILOT_MONITORING_TOKEN: expected 64 lowercase hexadecimal characters");
    return value;
}

/** Coalesce concurrent probes. A deadline bounds the caller's wait, not the
 * database operation. Keep the slot until that operation actually settles. */
export function createReadinessProbe(check: () => PromiseLike<unknown>,
    timeoutMs = READINESS_TIMEOUT_MS, cacheMs = READINESS_CACHE_MS,
    clock: () => number = () => performance.now()): () => Promise<boolean> {
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 2_147_483_647 ||
        !Number.isSafeInteger(cacheMs) || cacheMs < 0) throw new RangeError("Invalid readiness probe timing");
    let flight: Promise<boolean> | undefined;
    let cached: { ready: boolean; expires: number } | undefined;
    return () => {
        if (flight) return flight;
        if (cached && clock() < cached.expires) return Promise.resolve(cached.ready);
        let resolve!: (ready: boolean) => void;
        const result = new Promise<boolean>(r => { resolve = r; });
        flight = result;
        let finished = false;
        const finish = (ready: boolean) => {
            if (finished) return;
            finished = true;
            clearTimeout(timer);
            cached = { ready, expires: clock() + cacheMs };
            resolve(ready);
        };
        const timer = setTimeout(() => finish(false), timeoutMs);
        const settle = (ready: boolean) => {
            finish(ready);
            // A late success must not replace a previously published timeout.
            flight = undefined;
        };
        // Handles synchronous throws, rejections and Prisma's lazy thenables.
        void Promise.resolve().then(check).then(() => settle(true), () => settle(false));
        return result;
    };
}

function authorized(req: IncomingMessage, token: string): boolean {
    const values = req.headersDistinct.authorization;
    if (!values || values.length !== 1) return false;
    const match = /^Bearer ([0-9a-f]{64})$/i.exec(values[0]);
    if (!match) return false;
    // Scheme is case-insensitive; credential comparison is exact.
    return timingSafeEqual(Buffer.from(match[1], "ascii"), Buffer.from(token, "ascii"));
}

function send(res: ServerResponse, status: number, body: object): void {
    if (res.destroyed || res.writableEnded) return;
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.statusCode = status;
    res.end(JSON.stringify(body));
}

export function createMonitoringHandlers(probe: () => Promise<boolean>, configuredToken: string | undefined,
    snapshot: () => MetricsSnapshot = () => operationalMetrics.snapshot()) {
    const token = readMonitoringToken(configuredToken);
    return {
        live(_req: IncomingMessage, res: ServerResponse): void {
            send(res, 200, { success: true, status: "live" });
        },
        async ready(_req: IncomingMessage, res: ServerResponse): Promise<void> {
            let ready = false;
            try { ready = await probe(); } catch { /* never expose database errors */ }
            send(res, ready ? 200 : 503, { success: ready, status: ready ? "ready" : "not_ready" });
        },
        metrics(req: IncomingMessage, res: ServerResponse): void {
            if (!token) { send(res, 404, { success: false, message: "Not found" }); return; }
            if (!authorized(req, token)) {
                res.setHeader("WWW-Authenticate", 'Bearer realm="finpilot-monitoring"');
                send(res, 401, { success: false, message: "Unauthorized" }); return;
            }
            try { send(res, 200, snapshot()); }
            catch { send(res, 503, { success: false, message: "Metrics unavailable" }); }
        },
    };
}
