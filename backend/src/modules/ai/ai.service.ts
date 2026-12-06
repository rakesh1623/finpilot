import { openai } from "../../lib/openai.js";
import { env } from "../../config/env.js";
import { buildAIInstructions } from "./ai.instructions.js";
import { financialTools, executeFinancialTool } from "./ai.tools.js";
import { getConversationContext, saveConversationExchange } from "./conversation.service.js";
import { runCopilot } from "./copilot-runner.js";

export async function askFinancialCopilot(userId: string, message: string, conversationId?: string) {
    const history = conversationId ? await getConversationContext(userId, conversationId) : [];
    const instructions = buildAIInstructions();
    const { answer, toolsUsed } = await runCopilot({
        history, message,
        executeTool: (name, args) => executeFinancialTool(name, args, userId),
        requestRound: async (input, allowTools) => {
            const response = await openai.responses.create({
                model: env.OPENAI_MODEL,
                instructions,
                input,
                tools: financialTools,
                tool_choice: allowTools ? "auto" : "none",
                parallel_tool_calls: false,
                store: false,
                max_output_tokens: 1200,
            });
            return {
                status: response.status,
                calls: response.output.filter(item => item.type === "function_call"),
                text: response.output_text ?? "",
            };
        },
    });
    const conversation = await saveConversationExchange(userId, conversationId, message, answer);
    return { conversationId: conversation.id, title: conversation.title, answer, toolsUsed };
}
