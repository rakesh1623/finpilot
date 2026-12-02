"use client";

import {
    Bot,
    UserRound,
    Copy,
    Loader2,
} from "lucide-react";

import { toast } from "sonner";

import { Button } from "@/components/ui/button";

import { ChatMarkdown } from "./chat-markdown";

import {
    ToolExecutionIndicator,
} from "./tool-execution-indicator";

import type {
    ToolExecution,
} from "../copilot.types";
import { memo, useDeferredValue } from "react";

interface ChatMessageProps {
    role: "USER" | "ASSISTANT";
    content: string;
    tools?: ToolExecution[];
    isStreaming?: boolean;
    isPartial?: boolean;
}
const EMPTY_TOOLS: ToolExecution[] = [];
export const ChatMessage = memo(
    function ChatMessage({
        role,
        content,
        tools = EMPTY_TOOLS,
        isStreaming = false,
        isPartial = false,
    }: ChatMessageProps) {

        const deferredContent = useDeferredValue(content);

        const renderedContent = isStreaming
            ? deferredContent
            : content;
        const isUser = role === "USER";

        async function copyMessage() {
            try {
                await navigator.clipboard.writeText(content);

                toast.success("Message copied");
            } catch {
                toast.error("Unable to copy message");
            }
        }

        if (isUser) {
            return (
                <div className="flex items-start justify-end gap-3">

                    <div className="max-w-[85%] whitespace-pre-wrap wrap-break-word rounded-2xl rounded-tr-sm bg-teal-500/10 px-4 py-3 text-sm">
                        {content}
                    </div>

                    <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted">
                        <UserRound className="size-4" />
                    </div>

                </div>
            );
        }

        return (
            <div className="flex min-w-0 items-start gap-3">

                <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-teal-500/10 text-teal-500">
                    <Bot className="size-5" />
                </div>

                <div className="min-w-0 flex-1 space-y-2">

                    <div className="text-sm font-semibold">
                        FinPilot AI
                    </div>

                    <ToolExecutionIndicator tools={tools} />

                    {content ? (
                        <ChatMarkdown content={renderedContent} />
                    ) : isStreaming ? (
                        <div className="flex items-center gap-2 text-sm text-muted-foreground">
                            <Loader2 className="size-4 animate-spin" />
                            Analyzing your finances...
                        </div>
                    ) : null}

                    {isStreaming && content && (
                        <span className="inline-block h-4 w-1 animate-pulse rounded bg-teal-500" />
                    )}

                    {isPartial && (
                        <p className="text-xs text-amber-500">
                            Incomplete response — not confirmed as saved.
                        </p>
                    )}

                    {!isStreaming && content && (
                        <Button
                            variant="ghost"
                            size="sm"
                            onClick={copyMessage}
                            className="h-7 gap-2 text-xs text-muted-foreground"
                        >
                            <Copy className="size-3.5" />
                            Copy
                        </Button>
                    )}

                </div>
            </div>
        );
    }
);