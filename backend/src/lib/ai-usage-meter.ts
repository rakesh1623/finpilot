import { operationalMetrics } from "./operational-metrics.js";
import { AppError } from "../utils/AppError.js";
import { currentRequestId } from "../utils/privacy-log.js";
import { randomUUID } from "node:crypto";
import { checkAIActive } from "./ai-request.js";
import { AIUsageBudget, parseProviderUsage, type AIKind, type Usage } from "./ai-usage-policy.js";

export type UsageEvent = {
    event: "ai_provider_usage";
    operationId: string;
    requestId: string | null;
    kind: AIKind;
    model: string;
    round: number;
    utcDay: string;
    result: "returned" | "threw";
    usageSource: "reported" | "reservation";
    inputTokens: number | null;
    outputTokens: number | null;
    cachedInputTokens: number | null;
    estimatedCostMicrousd: string | null;
    budgetChargeMicrousd: string;
    reservationMicrousd: string;
    reservationExceeded: boolean;
};

/** One opaque correlation ID per chat request or new receipt extraction.
 * Only numeric usage and allowlisted metadata reach the log sink. */
export function createUsageMeter(budget: AIUsageBudget, userId: string, kind: AIKind, model: string,
    sink: (event: UsageEvent) => void = event => console.info(JSON.stringify(event)), metrics = operationalMetrics) {
    const operationId = randomUUID();
    const requestId = currentRequestId();
    let round = 0;
    return {
        async run<T>(signal: AbortSignal, work: (record: (raw: unknown) => void) => Promise<T>): Promise<T> {
            checkAIActive(signal);
            let settle: ReturnType<AIUsageBudget["reserve"]>;
            try { settle = budget.reserve(userId, kind, model); }
            catch (error) {
                if (error instanceof AppError) {
                    try { metrics.recordAIAdmissionDenial(kind, error.statusCode); } catch { /* preserve original denial */ }
                }
                throw error;
            }
            const currentRound = ++round;
            let usage: Usage | null = null;
            let result: UsageEvent["result"] = "threw";
            try {
                const value = await work(raw => { usage = parseProviderUsage(raw); });
                result = "returned";
                return value;
            } finally {
                const charge = settle(usage);
                const event: UsageEvent = {
                    event: "ai_provider_usage", operationId, requestId, kind, model, round: currentRound, utcDay: charge.utcDay, result,
                    usageSource: charge.usage ? "reported" : "reservation",
                    inputTokens: charge.usage?.input ?? null, outputTokens: charge.usage?.output ?? null,
                    cachedInputTokens: charge.usage?.cached ?? null,
                    estimatedCostMicrousd: charge.estimatedCostMicrousd, budgetChargeMicrousd: charge.budgetChargeMicrousd,
                    reservationMicrousd: charge.reservationMicrousd, reservationExceeded: charge.reservationExceeded,
                };
                // A logging outage must not change the financial operation's result.
                try { metrics.recordAIUsage(event); } catch { /* preserve provider result */ }
                try { sink(event); } catch { /* usage remains charged in memory */ }
            }
        },
    };
}
