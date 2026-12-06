import { AppError } from "../utils/AppError.js";

// Monetary arithmetic is integer micro-USD (one millionth of a dollar).
const MILLION = 1_000_000n;
export type Rates = Readonly<{ input: bigint; output: bigint }>;
export type AIKind = "copilot_json" | "copilot_stream" | "receipt";
export const RESERVATION = Object.freeze({
    copilot_json: Object.freeze({ input: 262_144, output: 1200 }),
    copilot_stream: Object.freeze({ input: 262_144, output: 1200 }),
    receipt: Object.freeze({ input: 32_768, output: 1500 }),
});
export type UsagePolicy = Readonly<{
    rates: ReadonlyMap<string, Rates>;
    userDaily: bigint;
    globalDaily: bigint;
}>;
export type Usage = Readonly<{ input: number; output: number; cached: number | null }>;

function invalidConfig(): never { throw new Error("Invalid FinPilot AI usage configuration; check model rates and daily budgets"); }
function usd(value: unknown): bigint {
    if (typeof value !== "string" || !/^(?:0|[1-9]\d{0,4})(?:\.\d{1,6})?$/.test(value)) invalidConfig();
    const [whole, fraction = ""] = value.split(".");
    const result = BigInt(whole) * MILLION + BigInt(fraction.padEnd(6, "0"));
    if (result <= 0n || result > 10_000n * MILLION) invalidConfig();
    return result;
}
function object(value: unknown): Record<string, unknown> | null {
    return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}
export function readUsagePolicy(env: Record<string, string | undefined>, models: readonly string[]): UsagePolicy {
    const names = new Set(models);
    if (!names.size || [...names].some(n => !/^[A-Za-z0-9._:-]{1,128}$/.test(n))) invalidConfig();
    const userDaily = usd(env.FINPILOT_AI_USER_DAILY_USD ?? "1");
    const globalDaily = usd(env.FINPILOT_AI_GLOBAL_DAILY_USD ?? "10");
    if (userDaily > globalDaily) invalidConfig();
    const rates = new Map<string, Rates>();
    // Only test processes may use synthetic prices. Never infer live model prices.
    if (env.NODE_ENV === "test" && env.FINPILOT_AI_PRICING_JSON === undefined) {
        for (const name of names) rates.set(name, { input: 400_000n, output: 1_600_000n });
    } else {
        const raw = env.FINPILOT_AI_PRICING_JSON;
        if (!raw || raw.length > 8192) invalidConfig();
        let parsed: Record<string, unknown> | null;
        try { parsed = object(JSON.parse(raw)); } catch { invalidConfig(); }
        if (!parsed || Object.keys(parsed).length !== names.size) invalidConfig();
        for (const name of names) {
            if (!Object.hasOwn(parsed, name)) invalidConfig();
            const entry = object(parsed[name]);
            if (!entry || Object.keys(entry).length !== 2 || !Object.hasOwn(entry, "inputUsdPerMillion") || !Object.hasOwn(entry, "outputUsdPerMillion")) invalidConfig();
            rates.set(name, { input: usd(entry.inputUsdPerMillion), output: usd(entry.outputUsdPerMillion) });
        }
    }
    return { rates, userDaily, globalDaily };
}

function count(value: unknown): value is number { return typeof value === "number" && Number.isSafeInteger(value) && value >= 0; }
export function parseProviderUsage(value: unknown): Usage | null {
    const usage = object(value);
    if (!usage) return null;
    const input = usage.input_tokens, output = usage.output_tokens, total = usage.total_tokens;
    if (!count(input) || input === 0 || !count(output) || !count(total) || !Number.isSafeInteger(input + output) || input + output !== total) return null;
    const cached = object(usage.input_tokens_details)?.cached_tokens;
    return { input, output, cached: count(cached) && cached <= input ? cached : null };
}

// Round up once; bill all input at the uncached configured rate. Reasoning tokens
// are already included in provider output_tokens, so do not add them again.
export function estimateMicrousd(usage: Pick<Usage, "input" | "output">, rates: Rates): bigint {
    if (!count(usage.input) || !count(usage.output) || rates.input <= 0n || rates.output <= 0n) throw new RangeError("Invalid AI cost inputs");
    return (BigInt(usage.input) * rates.input + BigInt(usage.output) * rates.output + MILLION - 1n) / MILLION;
}

type Day = { utcDay: string; total: bigint; users: Map<string, bigint> };
export type Settlement = {
    utcDay: string;
    usage: Usage | null;
    estimatedCostMicrousd: string | null;
    budgetChargeMicrousd: string;
    reservationMicrousd: string;
    reservationExceeded: boolean;
};

/** Single-process admission budget, not a provider billing cap. Synchronous
 * reservation prevents concurrent calls from spending the same headroom. */
export class AIUsageBudget {
    private day?: Day;
    constructor(private readonly policy: UsagePolicy, private readonly clock = Date.now, private readonly maxUsers = 10_000) {
        if (!Number.isSafeInteger(maxUsers) || maxUsers < 1) throw new RangeError("Invalid AI budget capacity");
    }
    reserve(userId: string, kind: AIKind, model: string): (usage: Usage | null) => Settlement {
        const rates = this.policy.rates.get(model);
        if (!rates) throw new AppError(503, "AI model pricing is not configured");
        const reservation = estimateMicrousd(RESERVATION[kind], rates);
        const utcDay = new Date(this.clock()).toISOString().slice(0, 10);
        // A backward wall-clock adjustment must not reset the budget.
        if (!this.day || utcDay > this.day.utcDay) this.day = { utcDay, total: 0n, users: new Map() };
        const day = this.day;
        const used = day.users.get(userId) ?? 0n;
        if (used + reservation > this.policy.userDaily) throw new AppError(429, "Daily AI budget reached or insufficient for this request. Try again after the UTC day resets.");
        if (day.total + reservation > this.policy.globalDaily) throw new AppError(503, "Daily AI service budget unavailable. Try again after the UTC day resets.");
        if (!day.users.has(userId) && day.users.size >= this.maxUsers) throw new AppError(503, "AI service budget capacity reached");
        day.users.set(userId, used + reservation);
        day.total += reservation;
        let result: Settlement | undefined;
        return usage => {
            if (result) return result;
            const estimated = usage ? estimateMicrousd(usage, rates) : null;
            const charge = estimated ?? reservation;
            const difference = charge - reservation;
            // Settle the original admission day even if midnight passed in flight.
            day.total += difference;
            day.users.set(userId, day.users.get(userId)! + difference);
            result = { utcDay: day.utcDay, usage, estimatedCostMicrousd: estimated?.toString() ?? null,
                budgetChargeMicrousd: charge.toString(), reservationMicrousd: reservation.toString(), reservationExceeded: charge > reservation };
            return result;
        };
    }
}
