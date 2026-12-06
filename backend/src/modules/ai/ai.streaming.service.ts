import type OpenAI from "openai";
import { openai } from "../../lib/openai.js";
import { env } from "../../config/env.js";
import { AppError } from "../../utils/AppError.js";
import type { SSEEvent } from "../../utils/sse.js";
import { buildAIInstructions } from "./ai.instructions.js";
import { financialTools, executeFinancialTool } from "./ai.tools.js";
import { saveConversationExchange } from "./conversation.service.js";
import { assertAnswerSize, type HistoryMessage } from "./ai-security.js";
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
    const instructions = buildAIInstructions();
    send("start", { conversationId: conversationId ?? null, status: "processing" });
    const { answer, toolsUsed } = await runCopilot({
        history, message, signal, onEvent: send,
        executeTool: (name, args) => executeFinancialTool(name, args, userId),
        requestRound: async (input, allowTools) => {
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
            }, { signal });
            let completed: OpenAI.Responses.Response | undefined;
            let text = "";
            for await (const event of stream) {
                signal.throwIfAborted();
                switch (event.type) {
                    case "response.output_text.delta": {
                        text += event.delta;
                        assertAnswerSize(text);
                        send("token", { text: event.delta });
                        break;
                    }
                    case "response.completed":
                        completed = event.response;
                        break;
                    case "response.failed":
                    case "response.incomplete":
                    case "error":
                        throw new AppError(502, "AI response could not be completed");
                }
            }
            if (!completed) throw new AppError(502, "AI stream ended unexpectedly");
            return {
                status: completed.status,
                calls: completed.output.filter(item => item.type === "function_call"),
                text,
            };
        },
    });
    signal.throwIfAborted();
    const conversation = await saveConversationExchange(userId, conversationId, message, answer);
    signal.throwIfAborted();
    send("done", { conversationId: conversation.id, title: conversation.title, answer, toolsUsed });
}
