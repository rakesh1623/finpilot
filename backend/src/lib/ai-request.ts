import type { EventEmitter } from "node:events";
import { AppError } from "../utils/AppError.js";

export const AI_DEADLINES = Object.freeze({
    copilotMs: 120_000,
    receiptMs: 60_000,
    providerMs: 30_000,
});

export function checkAIActive(signal: AbortSignal): void {
    if (!signal.aborted) return;
    const reason = signal.reason;
    if ((reason instanceof AppError && reason.statusCode === 504) ||
        (reason instanceof DOMException && reason.name === "TimeoutError")) {
        throw new AppError(504, "AI request timed out. Please try again.");
    }
    throw new AppError(499, "AI request cancelled");
}

/** Cooperative deadline: never race away from still-running DB or provider work. */
export async function withAIDeadline<T>(
    ms: number,
    parent: AbortSignal | undefined,
    work: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
    if (!Number.isSafeInteger(ms) || ms < 1 || ms > 2_147_483_647) {
        throw new RangeError("Invalid AI deadline");
    }
    const controller = new AbortController();
    const signal = parent ? AbortSignal.any([parent, controller.signal]) : controller.signal;
    const timer = setTimeout(() => controller.abort(new AppError(504, "AI request timed out")), ms);
    try {
        checkAIActive(signal);
        const result = await work(signal);
        checkAIActive(signal);
        return result;
    } catch (error) {
        checkAIActive(signal);
        throw error;
    } finally {
        clearTimeout(timer);
    }
}

/** Do not propagate provider messages, headers, bodies, IDs or credentials. */
export function providerError(error: unknown): AppError {
    const value = typeof error === "object" && error !== null
        ? error as { status?: unknown; name?: unknown } : {};
    if (value.status === 408 || value.name === "APIConnectionTimeoutError" || value.name === "TimeoutError") {
        return new AppError(504, "AI request timed out. Please try again.");
    }
    if (value.status === 429 || (typeof value.status === "number" && value.status >= 500 && value.status <= 599) || value.name === "APIConnectionError") {
        return new AppError(503, "AI service is temporarily unavailable. Please try again later.");
    }
    return new AppError(502, "AI service could not complete the request");
}

/** Exactly one adapter invocation; the callback must include stream consumption. */
export async function withProviderCall<T>(
    parent: AbortSignal,
    work: (signal: AbortSignal) => Promise<T>,
    ms: number = AI_DEADLINES.providerMs,
): Promise<T> {
    return withAIDeadline(ms, parent, async signal => {
        try {
            return await work(signal);
        } catch (error) {
            checkAIActive(signal);
            // Local protocol validation deliberately throws safe AppErrors.
            if (error instanceof AppError) throw error;
            throw providerError(error);
        }
    });
}

type ClientResponse = Pick<EventEmitter, "once" | "removeListener"> & {
    readonly destroyed: boolean;
    readonly writableEnded: boolean;
};

/** Keep the work slot occupied until the handler actually settles. */
export async function withClientCancellation<T>(
    response: ClientResponse,
    work: (signal: AbortSignal) => Promise<T>,
): Promise<T | undefined> {
    if (response.destroyed || response.writableEnded) return;
    const controller = new AbortController();
    const close = () => controller.abort();
    response.once("close", close);
    try {
        const result = await work(controller.signal);
        if (!controller.signal.aborted && !response.destroyed) return result;
    } catch (error) {
        if (!controller.signal.aborted && !response.destroyed) throw error;
    } finally {
        response.removeListener("close", close);
    }
}
