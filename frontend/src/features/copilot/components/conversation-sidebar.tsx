"use client";

import { useState } from "react";

import {
    Plus,
    MessageSquare,
    ChevronLeft,
    ChevronRight,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

import { cn } from "@/lib/utils";

import {
    SectionError,
} from "@/components/shared/section-error";

import {
    useGetConversationsQuery,
} from "../copilotApi";

import {
    CONVERSATION_PAGE_SIZE,
} from "../copilot.constants";

import {
    getConversationTitle,
} from "../copilot.utils";

import {
    ConversationActions,
} from "./conversation-actions";

interface ConversationSidebarProps {
    activeId: string | null;
    disabled: boolean;
    onNewChat: () => void;
    onSelect: (id: string) => void;
    onDeleted: (id: string) => void;
}

export function ConversationSidebar({
    activeId,
    disabled,
    onNewChat,
    onSelect,
    onDeleted,
}: ConversationSidebarProps) {
    const [page, setPage] = useState(1);

    const query = useGetConversationsQuery(
        {
            page,
            limit: CONVERSATION_PAGE_SIZE,
        },
        {
            refetchOnFocus: true,
            refetchOnReconnect: true,
        }
    );

    const data = query.currentData?.data;

    const conversations = data?.conversations;

    const pagination = data?.pagination;

    return (
        <div className="flex h-full min-h-0 flex-col bg-card">

            <div className="border-b p-3">

                <Button
                    disabled={disabled}
                    onClick={() => {
                        setPage(1);
                        onNewChat();
                    }}
                    className="w-full gap-2 bg-teal-600 text-white hover:bg-teal-700"
                >
                    <Plus className="size-4" />
                    New chat
                </Button>

            </div>

            <div className="min-h-0 flex-1 overflow-y-auto p-3">

                <p className="mb-3 px-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    Conversations
                </p>

                {query.isError && (
                    <SectionError
                        title="Unable to load conversations"
                        onRetry={() => void query.refetch()}
                    />
                )}

                {!query.isError &&
                    query.isFetching &&
                    !data && (
                        <div className="space-y-2">
                            {Array.from({ length: 5 }).map(
                                (_, index) => (
                                    <Skeleton
                                        key={index}
                                        className="h-10 w-full"
                                    />
                                )
                            )}
                        </div>
                    )}

                {!query.isError &&
                    !query.isFetching &&
                    !Array.isArray(conversations) && (
                        <SectionError
                            title="Unexpected response"
                            message="Conversation history is unavailable."
                            onRetry={() => void query.refetch()}
                        />
                    )}

                {conversations?.length === 0 && (
                    <p className="px-2 py-4 text-center text-sm text-muted-foreground">
                        No conversations yet.
                    </p>
                )}

                <div className="space-y-1">

                    {Array.isArray(conversations) &&
                        conversations.map((conversation) => (
                            <div
                                key={conversation.id}
                                className={cn(
                                    "flex items-center rounded-lg hover:bg-muted",

                                    activeId === conversation.id &&
                                    "bg-teal-500/10 text-teal-500"
                                )}
                            >

                                <button
                                    type="button"
                                    disabled={disabled}
                                    aria-current={
                                        activeId === conversation.id
                                            ? "true"
                                            : undefined
                                    }
                                    onClick={() =>
                                        onSelect(conversation.id)
                                    }
                                    className="flex min-w-0 flex-1 items-center gap-2 px-2 py-3 text-left text-sm disabled:opacity-60"
                                >
                                    <MessageSquare className="size-4 shrink-0" />

                                    <span className="truncate">
                                        {getConversationTitle(
                                            conversation.title
                                        )}
                                    </span>
                                </button>

                                <ConversationActions
                                    conversation={conversation}
                                    disabled={disabled}
                                    onDeleted={(id) => {
                                        if (
                                            conversations.length === 1 &&
                                            page > 1
                                        ) {
                                            setPage((value) => value - 1);
                                        }

                                        onDeleted(id);
                                    }}
                                />

                            </div>
                        ))}

                </div>

            </div>

            {pagination && pagination.totalPages > 1 && (
                <div className="flex items-center justify-between border-t p-3">

                    <Button
                        variant="ghost"
                        size="icon"
                        aria-label="Previous conversations"
                        disabled={page <= 1 || disabled}
                        onClick={() =>
                            setPage((value) => value - 1)
                        }
                    >
                        <ChevronLeft className="size-4" />
                    </Button>

                    <span className="text-xs text-muted-foreground">
                        {page} / {pagination.totalPages}
                    </span>

                    <Button
                        variant="ghost"
                        size="icon"
                        aria-label="Next conversations"
                        disabled={
                            page >= pagination.totalPages ||
                            disabled
                        }
                        onClick={() =>
                            setPage((value) => value + 1)
                        }
                    >
                        <ChevronRight className="size-4" />
                    </Button>

                </div>
            )}

        </div>
    );
}