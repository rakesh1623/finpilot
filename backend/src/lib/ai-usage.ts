import { env } from "../config/env.js";
import { AIUsageBudget, readUsagePolicy, type AIKind } from "./ai-usage-policy.js";
import { createUsageMeter } from "./ai-usage-meter.js";

// Both Copilot transports and receipt scanning share the same process budget.
const policy = readUsagePolicy(process.env, [env.OPENAI_MODEL, env.OPENAI_VISION_MODEL]);
const budget = new AIUsageBudget(policy);
export function meterAIRequest(userId: string, kind: AIKind) {
    const model = kind === "receipt" ? env.OPENAI_VISION_MODEL : env.OPENAI_MODEL;
    return createUsageMeter(budget, userId, kind, model);
}
