import { meterAIRequest } from "../../lib/ai-usage.js";
import { AI_DEADLINES, checkAIActive, withAIDeadline, withProviderCall } from "../../lib/ai-request.js";
import { openai } from "../../lib/openai.js";
import { env } from "../../config/env.js";
import { buildAIInstructions } from "./ai.instructions.js";
import { financialTools, executeFinancialTool } from "./ai.tools.js";
import { getConversationContext, saveConversationExchange } from "./conversation.service.js";
import { runCopilot } from "./copilot-runner.js";

export async function askFinancialCopilot(userId: string, message: string, conversationId?: string, parent?: AbortSignal) {
    return withAIDeadline(AI_DEADLINES.copilotMs, parent, async signal => {
        const history = conversationId ? await getConversationContext(userId, conversationId) : [];
        checkAIActive(signal);
        const instructions = buildAIInstructions();
        const meter = meterAIRequest(userId, "copilot_json");
        const { answer, toolsUsed } = await runCopilot({
            history, message, signal,
            executeTool: (name, args) => executeFinancialTool(name, args, userId),
            requestRound: (input, allowTools) => withProviderCall(signal, providerSignal => meter.run(providerSignal, async recordUsage => {
                const response = await openai.responses.create({
                    model: env.OPENAI_MODEL,
                    instructions,
                    input,
                    tools: financialTools,
                    tool_choice: allowTools ? "auto" : "none",
                    parallel_tool_calls: false,
                    store: false,
                    max_output_tokens: 1200,
                }, { signal: providerSignal });
                recordUsage(response.usage);
                return {
                    status: response.status,
                    calls: response.output.filter(item => item.type === "function_call"),
                    text: response.output_text ?? "",
                };
            })),
        });
        checkAIActive(signal);
        const conversation = await saveConversationExchange(userId, conversationId, message, answer);
        checkAIActive(signal);
        return { conversationId: conversation.id, title: conversation.title, answer, toolsUsed };
    });
}
