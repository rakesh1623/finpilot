"use client";

import {
    useEffect,
    useRef,
    useState,
} from "react";

import { ArrowDown } from "lucide-react";

import { Button } from "@/components/ui/button";

import { ChatMessage } from "./chat-message";

import type {
    ConversationMessage,
    StreamState,
} from "../copilot.types";

interface ChatMessageListProps {
    messages: ConversationMessage[];
    pendingMessage: string | null;
    stream: StreamState;
    showStream: boolean;
}

export function ChatMessageList({
    messages,
    pendingMessage,
    stream,
    showStream,
}: ChatMessageListProps) {
    const containerRef =
        useRef<HTMLDivElement>(null);

    const followRef = useRef(true);

    const [showScrollButton, setShowScrollButton] =
        useState(false);

    const visibleMessages = messages.filter(
        (message) =>
            message.role === "USER" ||
            message.role === "ASSISTANT"
    );

    const streaming =
        stream.status === "connecting" ||
        stream.status === "streaming";

    useEffect(() => {
        const container = containerRef.current;

        if (container && followRef.current) {
            container.scrollTop =
                container.scrollHeight;
        }
    }, [
        messages,
        pendingMessage,
        stream.answer,
        stream.tools,
        stream.status,
    ]);

    function handleScroll() {
        const container = containerRef.current;

        if (!container) return;

        const distance =
            container.scrollHeight -
            container.scrollTop -
            container.clientHeight;

        followRef.current = distance < 120;

        setShowScrollButton(!followRef.current);
    }

    function scrollToBottom() {
        followRef.current = true;

        containerRef.current?.scrollTo({
            top: containerRef.current.scrollHeight,
            behavior: "smooth",
        });

        setShowScrollButton(false);
    }

    return (
        <div className="relative min-h-0 flex-1">

            <div
                ref={containerRef}
                onScroll={handleScroll}
                role="region"
                aria-label="Conversation messages"
                className="h-full overflow-y-auto"
            >

                <div className="mx-auto max-w-3xl space-y-7 px-4 py-6 sm:px-6">

                    {visibleMessages.map((message) => (
                        <ChatMessage
                            key={message.id}
                            role={
                                message.role === "USER"
                                    ? "USER"
                                    : "ASSISTANT"
                            }
                            content={message.content}
                        />
                    ))}

                    {pendingMessage && (
                        <ChatMessage
                            role="USER"
                            content={pendingMessage}
                        />
                    )}

                    {showStream && (
                        <ChatMessage
                            role="ASSISTANT"
                            content={stream.answer}
                            tools={stream.tools}
                            isStreaming={streaming}
                            isPartial={
                                stream.status === "cancelled" ||
                                stream.status === "error"
                            }
                        />
                    )}

                </div>

            </div>

            {showScrollButton && (
                <Button
                    variant="outline"
                    size="icon"
                    aria-label="Scroll to latest message"
                    onClick={scrollToBottom}
                    className="absolute bottom-4 left-1/2 -translate-x-1/2 rounded-full shadow"
                >
                    <ArrowDown className="size-4" />
                </Button>
            )}

        </div>
    );
}