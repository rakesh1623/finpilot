import { meterAIRequest } from "../../lib/ai-usage.js";
import { checkAIActive, withProviderCall } from "../../lib/ai-request.js";
import { openai } from "../../lib/openai.js";
import { env } from "../../config/env.js";
import type { SSEEvent } from "../../utils/sse.js";
import { buildAIInstructions } from "./ai.instructions.js";
import { financialTools, executeFinancialTool } from "./ai.tools.js";
import { saveConversationExchange } from "./conversation.service.js";
import type { HistoryMessage } from "./ai-security.js";
import { consumeCopilotStream } from "./copilot-stream.js";
import { runCopilot } from "./copilot-runner.js";

type StreamingOptions = {
    userId: string;
    message: string;
    conversationId?: string;
    history: HistoryMessage[];
    signal: AbortSignal;
    send: (event: SSEEvent, data: unknown) => void;
};

export async function streamFinancialCopilot(options: StreamingOptions) {
    const { userId, message, conversationId, history, signal, send } = options;
    checkAIActive(signal);
    const instructions = buildAIInstructions();
    const meter = meterAIRequest(userId, "copilot_stream");
    send("start", { conversationId: conversationId ?? null, status: "processing" });
    const { answer, toolsUsed } = await runCopilot({
        history, message, signal, onEvent: send,
        executeTool: (name, args) => executeFinancialTool(name, args, userId),
        requestRound: (input, allowTools) => withProviderCall(signal, providerSignal => meter.run(providerSignal, async recordUsage => {
            const stream = await openai.responses.create({
                model: env.OPENAI_MODEL,
                instructions,
                input,
                tools: financialTools,
                tool_choice: allowTools ? "auto" : "none",
                parallel_tool_calls: false,
                store: false,
                max_output_tokens: 1200,
                stream: true,
            }, { signal: providerSignal });
            return consumeCopilotStream(stream, providerSignal, recordUsage, delta => send("token", { text: delta }));
        })),
    });
    checkAIActive(signal);
    const conversation = await saveConversationExchange(userId, conversationId, message, answer);
    checkAIActive(signal);
    send("done", { conversationId: conversation.id, title: conversation.title, answer, toolsUsed });
}
