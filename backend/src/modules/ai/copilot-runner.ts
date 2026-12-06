import { AppError } from "../../utils/AppError.js";
import {
    AI_LIMITS, assertAnswerSize, encodeToolResult, prepareCopilotInput,
    requireAnswer, validateRoundCalls,
    type CopilotInput, type FinancialToolName, type HistoryMessage,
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

export async function runCopilot(options: CopilotRunnerOptions) {
    const { signal, requestRound, executeTool, onEvent } = options;
    const input = prepareCopilotInput(options.history, options.message);
    const seen = new Set<string>();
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
