import { AppError } from "../../utils/AppError.js";

export const FINANCIAL_TOOL_NAMES = [
    "get_financial_overview", "get_category_spending", "get_budget_status",
    "compare_monthly_spending", "get_spending_trends", "search_transactions",
    "get_top_expenses", "get_budget_recommendations", "get_savings_analysis",
] as const;
export type FinancialToolName = typeof FINANCIAL_TOOL_NAMES[number];
const allowedNames: ReadonlySet<string> = new Set(FINANCIAL_TOOL_NAMES);
export function isFinancialToolName(name: unknown): name is FinancialToolName {
    return typeof name === "string" && allowedNames.has(name);
}

export const AI_LIMITS = Object.freeze({
    toolRounds: 5,
    argumentBytes: 4096,
    resultBytes: 64 * 1024,
    totalResultBytes: 128 * 1024,
    historyMessages: 20,
    historyBytes: 48 * 1024,
    answerBytes: 16 * 1024,
    messageUnits: 2000,
});

export type ChatInput = { role: "user" | "assistant"; content: string };
export type FinancialCall = {
    type: "function_call";
    name: FinancialToolName;
    call_id: string;
    arguments: string;
};
export type CopilotInput = ChatInput | FinancialCall | {
    type: "function_call_output";
    call_id: string;
    output: string;
};
export type HistoryMessage = { role: string; content: string };

export function hasBoundedArguments(raw: unknown): raw is string {
    return typeof raw === "string" && Buffer.byteLength(raw, "utf8") <= AI_LIMITS.argumentBytes;
}

export function parseBoundedToolArguments(raw: unknown): Record<string, unknown> | null {
    if (!hasBoundedArguments(raw)) return null;
    try {
        const value: unknown = JSON.parse(raw);
        if (!value || typeof value !== "object" || Array.isArray(value)) return null;
        if (Object.keys(value).some(key => ["__proto__", "constructor", "prototype"].includes(key))) return null;
        return value as Record<string, unknown>;
    } catch {
        return null;
    }
}

function protocolError(): never {
    throw new AppError(502, "AI returned an unsupported tool response");
}

export function validateRoundCalls(
    status: unknown, calls: readonly unknown[], allowTools: boolean, seen: Set<string>
): FinancialCall[] {
    if (status !== "completed") {
        throw new AppError(502, "AI did not return a complete response");
    }
    if (!Array.isArray(calls) || calls.length > 1 || (!allowTools && calls.length)) {
        protocolError();
    }
    return calls.map(value => {
        if (!value || typeof value !== "object") protocolError();
        const call = value as Record<string, unknown>;
        if (call.type !== "function_call" || !isFinancialToolName(call.name) ||
            typeof call.call_id !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(call.call_id) ||
            seen.has(call.call_id) || !hasBoundedArguments(call.arguments)) protocolError();
        seen.add(call.call_id);
        // Never replay arbitrary properties from the model's response.
        return { type: "function_call", name: call.name, call_id: call.call_id, arguments: call.arguments };
    });
}

export function prepareCopilotInput(history: readonly HistoryMessage[], message: string): CopilotInput[] {
    if (typeof message !== "string" || !message.trim() || message.length > AI_LIMITS.messageUnits) {
        throw new AppError(400, "Invalid chat message");
    }
    const selected: ChatInput[] = [];
    let bytes = 0;
    // Keep a contiguous recent suffix; never promote stored text to a privileged role.
    for (const item of history.slice(-AI_LIMITS.historyMessages).reverse()) {
        if ((item.role !== "USER" && item.role !== "ASSISTANT") || typeof item.content !== "string") {
            throw new AppError(502, "Invalid conversation context");
        }
        const input: ChatInput = { role: item.role === "USER" ? "user" : "assistant", content: item.content };
        const size = Buffer.byteLength(JSON.stringify(input), "utf8") + 1;
        if (bytes + size > AI_LIMITS.historyBytes) break;
        bytes += size;
        selected.unshift(input);
    }
    while (selected[0]?.role === "assistant") selected.shift();
    return [...selected, { role: "user", content: message }];
}

// The current read-only services return JSON-compatible financial summaries.
// Strip known internal metadata keys at the model boundary only, not from HTTP APIs.
const privateKeys = new Set([
    "id", "userId", "categoryId", "transactionId", "budgetId", "conversationId",
    "receiptId", "importBatchId", "sourceAccountId", "sourceFingerprint", "fingerprint",
    "sourceMetadata", "rawData", "fileHash", "imageHash", "sourceIntegritySeal",
    "password", "passwordHash", "token", "accessToken", "refreshToken", "email",
    "accountNumber", "cardNumber", "referenceNumber", "__proto__", "constructor", "prototype",
]);

export function encodeToolResult(result: unknown, usedBytes: number): { output: string; bytes: number } {
    let output: string;
    try {
        if (!result || typeof result !== "object" || Array.isArray(result)) throw new Error("Invalid result");
        output = JSON.stringify({ kind: "financial_tool_data", data: result }, (key, value) =>
            privateKeys.has(key) ? undefined : value);
    } catch {
        throw new AppError(502, "AI financial data could not be processed");
    }
    const bytes = Buffer.byteLength(output, "utf8");
    if (bytes > AI_LIMITS.resultBytes || usedBytes + bytes > AI_LIMITS.totalResultBytes) {
        // Never silently truncate an aggregate or represent incomplete data as complete.
        throw new AppError(502, "AI financial data exceeded the processing limit. Try a narrower question.");
    }
    return { output, bytes };
}

export function assertAnswerSize(text: string): void {
    if (typeof text !== "string" || Buffer.byteLength(text, "utf8") > AI_LIMITS.answerBytes) {
        throw new AppError(502, "AI response exceeded the processing limit");
    }
}

export function requireAnswer(text: string): string {
    assertAnswerSize(text);
    if (!text.trim()) throw new AppError(502, "AI did not return an answer");
    return text.trim();
}
