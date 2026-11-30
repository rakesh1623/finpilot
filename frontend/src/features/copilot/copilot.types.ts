import type { Pagination } from "@/types/api.types";

export type MessageRole =
    | "USER"
    | "ASSISTANT"
    | "TOOL";

export interface Conversation {
    id: string;
    title: string | null;
    createdAt: string;
    updatedAt: string;

    _count?: {
        messages: number;
    };
}

export interface ConversationMessage {
    id: string;
    conversationId: string;
    role: MessageRole;
    content: string;
    createdAt: string;
}

export interface ConversationListQuery {
    page: number;
    limit: number;
}

export interface ConversationListResponse {
    conversations: Conversation[];
    pagination: Pagination;
}

export interface ConversationHistoryQuery {
    id: string;
    limit: number;
}

export interface ConversationHistoryResponse {
    conversation: Conversation;
    messages: ConversationMessage[];
    pagination?: Pagination;
}

export interface RenameConversationRequest {
    id: string;
    title: string;
}

export interface ChatRequest {
    message: string;
    conversationId?: string;
}

export interface ChatResponse {
    conversationId: string;
    title: string | null;
    answer: string;
    toolsUsed: string[];
}

export type ToolExecutionStatus =
    | "running"
    | "completed"
    | "failed"
    | "cancelled";

export interface ToolExecution {
    id: string;
    name: string;
    status: ToolExecutionStatus;
}

export type StreamStatus =
    | "idle"
    | "connecting"
    | "streaming"
    | "completed"
    | "cancelled"
    | "error";

export interface StreamState {
    status: StreamStatus;
    answer: string;
    tools: ToolExecution[];
    error: string | null;
    result: ChatResponse | null;
}

export interface SSEEvent {
    event: string;
    data: string;
}