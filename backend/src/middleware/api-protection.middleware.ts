import type { Request, Response, RequestHandler } from "express";
import { createHash } from "node:crypto";
import { FixedWindowLimiter, WorkGate, clientIpKey, type Admission } from "../utils/api-protection.js";
import { AppError } from "../utils/AppError.js";

const minute = 60_000;
const hour = 60 * minute;
const ipKey = (req: Request) => clientIpKey(req.ip ?? req.socket.remoteAddress);
function userKey(req: Request): string {
    if (!req.user?.userId) throw new AppError(401, "Authentication required");
    return req.user.userId;
}
function reject(res: Response, decision: Exclude<Admission, { allowed: true }>, message: string) {
    res.setHeader("Retry-After", String(decision.retryAfter));
    res.setHeader("Cache-Control", "no-store");
    res.status(decision.saturated ? 503 : 429).json({ success: false, message: decision.saturated ? "Service is busy. Please try again shortly." : message, retryAfter: decision.retryAfter });
}
function limit(limiter: FixedWindowLimiter, key: (req: Request) => string | undefined, message: string): RequestHandler {
    return (req, res, next) => {
        const id = key(req);
        if (id === undefined) return next();
        const result = limiter.take(id);
        if (!result.allowed) { reject(res, result, message); return; }
        next();
    };
}

type Handler = (req: Request, res: Response) => unknown | Promise<unknown>;
function protectWork(gate: WorkGate, key: (req: Request) => string, message: string) {
    return (handler: Handler): RequestHandler => async (req, res) => {
        if (res.destroyed) return;
        const release = gate.acquire(key(req));
        if (!release) { reject(res, { allowed: false, retryAfter: 5 }, message); return; }
        try { await handler(req, res); } finally { release(); }
    };
}

/** Separate instances for tests; production routers share one process-local instance. */
export function createApiProtection(clock?: () => number) {
    const window = (limit: number, windowMs: number, maxKeys = 10_000) => new FixedWindowLimiter({ limit, windowMs, maxKeys }, clock);
    const userLimit = (n: number, ms: number, message: string) => limit(window(n, ms), userKey, message);
    const authMessage = "Too many authentication attempts. Please try again later.";
    const aiMessage = "AI request limit reached. Please try again later.";
    const receiptMessage = "Receipt scan limit reached. Please try again later.";
    const importMessage = "Import upload limit reached. Please try again later.";
    return {
        global: limit(window(3000, minute, 1), () => "all", "API is receiving too many requests. Please try again later."),
        ip: limit(window(600, minute), ipKey, "Too many requests. Please try again later."),
        user: userLimit(240, minute, "Too many account requests. Please try again later."),
        authIp: limit(window(40, 15 * minute), ipKey, authMessage),
        authEmail: limit(window(20, 15 * minute), req => {
            const email: unknown = req.body?.email;
            if (typeof email !== "string") return undefined;
            const normalized = email.trim().toLowerCase();
            if (!normalized || normalized.length > 254) return undefined;
            // No plaintext email in limiter keys; no account existence lookup.
            return createHash("sha256").update(normalized).digest("hex");
        }, authMessage),
        aiMinute: userLimit(10, minute, aiMessage),
        aiHour: userLimit(60, hour, aiMessage),
        receiptMinute: userLimit(5, minute, receiptMessage),
        receiptHour: userLimit(30, hour, receiptMessage),
        importMinute: userLimit(10, minute, importMessage),
        importHour: userLimit(60, hour, importMessage),
        confirm: userLimit(10, minute, "Import confirmation limit reached. Please try again later."),
        authWork: protectWork(new WorkGate(4, 2), ipKey, "Authentication is busy. Please try again shortly."),
        aiWork: protectWork(new WorkGate(4, 1), userKey, "An AI request is already running or the service is busy. Please try again shortly."),
        receiptWork: protectWork(new WorkGate(2, 1), userKey, "Receipt processing is busy. Please try again shortly."),
        importWork: protectWork(new WorkGate(2, 1), userKey, "Import processing is busy. Please try again shortly."),
    };
}
export const apiProtection = createApiProtection();
