import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { performance } from "node:perf_hooks";

import { HTTP_FAMILIES, operationalMetrics } from "../lib/operational-metrics.js";

const families = new Set<string>(HTTP_FAMILIES);
const methods = new Set(["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]);

type RequestContext = { requestId: string; logicalStatus: number | null };
const context = new AsyncLocalStorage<RequestContext>();

export function currentRequestId(): string | null {
    return context.getStore()?.requestId ?? null;
}

// Call only with an application-controlled status, never a raw provider error.
export function markRequestFailure(status: number): void {
    const active = context.getStore();
    if (active && active.logicalStatus === null) {
        active.logicalStatus = Number.isInteger(status) && status >= 400 && status <= 599 ? status : 500;
    }
}

export function requestFamily(url: string | undefined): string {
    // Only a fixed label is returned. No raw path, ID or query is logged.
    const segment = /^\/api\/v1\/([a-z]+)(?=\/|\?|$)/i.exec(url ?? "")?.[1]?.toLowerCase();
    return segment && families.has(segment) ? segment : "other";
}

export type RequestLog = {
    event: "http_request";
    timestamp: string;
    requestId: string;
    method: string;
    routeFamily: string;
    statusCode: number | null;
    logicalStatus: number | null;
    outcome: "completed" | "rejected" | "failed" | "disconnected";
    durationMs: number;
};

export function createRequestLogger(sink: (event: RequestLog) => void = event => console.info(JSON.stringify(event)), metrics = operationalMetrics) {
    return (req: IncomingMessage, res: ServerResponse, next: () => void): void => {
        // Ignore all caller-supplied request IDs, including valid UUIDs.
        const active: RequestContext = { requestId: randomUUID(), logicalStatus: null };
        const start = performance.now();
        const routeFamily = requestFamily(req.url);
        const method = req.method && methods.has(req.method) ? req.method : "OTHER";
        res.setHeader("X-Request-Id", active.requestId);
        let logged = false;
        const finish = () => record(false);
        const close = () => record(!res.writableFinished);
        function record(disconnected: boolean) {
            if (logged) return;
            logged = true;
            res.removeListener("finish", finish);
            res.removeListener("close", close);
            const statusCode = res.headersSent ? res.statusCode : null;
            const effective = active.logicalStatus ?? statusCode ?? 500;
            const outcome = disconnected ? "disconnected" : effective >= 500 ? "failed" : effective >= 400 ? "rejected" : "completed";
            const event: RequestLog = {
                event: "http_request", timestamp: new Date().toISOString(), requestId: active.requestId,
                method, routeFamily, statusCode, logicalStatus: active.logicalStatus, outcome,
                durationMs: Math.round(Math.max(0, performance.now() - start) * 100) / 100,
            };
            try { metrics.recordHttp(event); } catch { /* metrics must not change the HTTP result */ }
            try { sink(event); } catch { /* logging must not change the HTTP result */ }
        }
        res.once("finish", finish);
        res.once("close", close);
        context.run(active, next);
    };
}
