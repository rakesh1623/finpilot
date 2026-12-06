import { checkAIActive } from "../../lib/ai-request.js";
import { AppError } from "../../utils/AppError.js";
import { assertAnswerSize } from "./ai-security.js";
import type { ModelRound } from "./copilot-runner.js";

function object(value: unknown): Record<string, unknown> | null {
    return value !== null && typeof value === "object" && !Array.isArray(value)
        ? value as Record<string, unknown> : null;
}
function invalidStream(): never {
    throw new AppError(502, "AI response could not be completed");
}

/** Consume the provider stream inside the existing deadline and usage reservation.
 * No successful round without exactly one terminal completed response. */
export async function consumeCopilotStream(
    stream: AsyncIterable<unknown>,
    signal: AbortSignal,
    recordUsage: (raw: unknown) => void,
    sendToken: (delta: string) => void,
): Promise<ModelRound> {
    checkAIActive(signal);
    let completed: Record<string, unknown> | undefined;
    let text = "";
    for await (const raw of stream) {
        // Never replace the first terminal usage or emit tokens after completion.
        if (completed) invalidStream();
        const event = object(raw);
        if (!event || typeof event.type !== "string") invalidStream();
        const terminal = event.type === "response.completed" || event.type === "response.failed" || event.type === "response.incomplete";
        const response = terminal ? object(event.response) : null;
        if (terminal) recordUsage(response?.usage);
        checkAIActive(signal);
        switch (event.type) {
            case "response.output_text.delta":
                if (typeof event.delta !== "string") invalidStream();
                text += event.delta;
                assertAnswerSize(text);
                sendToken(event.delta);
                break;
            case "response.completed":
                if (!response || response.status !== "completed" || !Array.isArray(response.output) ||
                    response.output.some(item => typeof object(item)?.type !== "string")) invalidStream();
                completed = response;
                break;
            case "response.failed":
            case "response.incomplete":
            case "error":
                invalidStream();
        }
    }
    checkAIActive(signal);
    if (!completed) throw new AppError(502, "AI stream ended unexpectedly");
    const output = completed.output as Record<string, unknown>[];
    return { status: completed.status, calls: output.filter(item => item.type === "function_call"), text };
}
