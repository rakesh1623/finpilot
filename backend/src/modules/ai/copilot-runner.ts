import { AppError } from "../../utils/AppError.js";
import {
    AI_LIMITS, assertAnswerSize, encodeToolResult, prepareCopilotInput, parseBoundedToolArguments,
    requireAnswer, validateRoundCalls,
    type CopilotInput, type FinancialToolName, type HistoryMessage, type FinancialCall,
} from "./ai-security.js";

export type ModelRound = { status: unknown; calls: readonly unknown[]; text: string };
export type CopilotRunnerOptions = {
    history: readonly HistoryMessage[];
    message: string;
    signal?: AbortSignal;
    requestRound: (input: CopilotInput[], allowTools: boolean) => Promise<ModelRound>;
    // The adapter closes over the authenticated user ID; the model never supplies it.
    executeTool: (name: FinancialToolName, rawArguments: string) => Promise<unknown>;
    onEvent?: (event: "reset" | "tool_start" | "tool_end", data: unknown) => void;
};

// All current tool schemas accept flat primitive fields. Canonicalize only
// that shape; never coerce values or alter the arguments sent to validation.
// Invalid/nested arguments use exact raw identity instead.
function toolRequestKey(call: FinancialCall): string {
    const args = parseBoundedToolArguments(call.arguments);
    const flat = args && Object.values(args).every(value => value === null ||
        typeof value === "string" || typeof value === "boolean" ||
        (typeof value === "number" && Number.isFinite(value)));
    return JSON.stringify([call.name, flat ? "flat" : "raw", flat
        ? Object.entries(args!).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
        : call.arguments]);
}

export async function runCopilot(options: CopilotRunnerOptions) {
    const { signal, requestRound, executeTool, onEvent } = options;
    const input = prepareCopilotInput(options.history, options.message);
    const seen = new Set<string>();
    const executed = new Set<string>();
    const toolsUsed: string[] = [];
    let resultBytes = 0;

    for (let round = 0; round <= AI_LIMITS.toolRounds; round++) {
        signal?.throwIfAborted();
        const allowTools = round < AI_LIMITS.toolRounds;
        const response = await requestRound(input, allowTools);
        signal?.throwIfAborted();
        const calls = validateRoundCalls(response.status, response.calls, allowTools, seen);
        assertAnswerSize(response.text);
        if (!calls.length) return { answer: requireAnswer(response.text), toolsUsed };

        if (response.text.length) onEvent?.("reset", { reason: "additional_tool_execution" });
        for (const call of calls) {
            signal?.throwIfAborted();
            const key = toolRequestKey(call);
            if (executed.has(key)) {
                throw new AppError(502, "AI repeated a financial tool request. Please try a narrower question.");
            }
            executed.add(key);
            onEvent?.("tool_start", { name: call.name });
            const result = await executeTool(call.name, call.arguments);
            signal?.throwIfAborted();
            const encoded = encodeToolResult(result, resultBytes);
            resultBytes += encoded.bytes;
            input.push(call, { type: "function_call_output", call_id: call.call_id, output: encoded.output });
            toolsUsed.push(call.name);
            const failed = typeof result === "object" && result !== null && "error" in result;
            onEvent?.("tool_end", { name: call.name, status: failed ? "failed" : "completed" });
        }
    }
    throw new AppError(502, "AI exceeded the maximum tool-call rounds");
}
