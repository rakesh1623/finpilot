"use client";

import {
    useRef,
    useState,
} from "react";

import {
    Sparkles,
    History,
    AlertCircle,
    Loader2,
    RefreshCw,
} from "lucide-react";

import { Button } from "@/components/ui/button";

import {
    Sheet,
    SheetContent,
    SheetHeader,
    SheetTitle,
    SheetDescription,
    SheetTrigger,
} from "@/components/ui/sheet";

import {
    SectionError,
} from "@/components/shared/section-error";

import {
    useGetConversationQuery,
    useLazyGetConversationQuery,
} from "../copilotApi";

import {
    MESSAGE_HISTORY_LIMIT,
    MAX_CHAT_MESSAGE_LENGTH,
} from "../copilot.constants";

import {
    getConversationTitle,
} from "../copilot.utils";

import {
    useCopilotStream,
} from "../hooks/use-copilot-stream";

import {
    ConversationSidebar,
} from "./conversation-sidebar";

import {
    ChatEmptyState,
} from "./chat-empty-state";

import {
    ChatMessageList,
} from "./chat-message-list";

import {
    ChatComposer,
} from "./chat-composer";

import type {
    ConversationMessage,
} from "../copilot.types";

export function FinancialCopilot() {
    const [activeId, setActiveId] =
        useState<string | null>(null);

    const [mobileHistoryOpen, setMobileHistoryOpen] =
        useState(false);

    const [pendingMessage, setPendingMessage] =
        useState<string | null>(null);

    const [showStream, setShowStream] =
        useState(false);

    const [historySnapshot, setHistorySnapshot] =
        useState<ConversationMessage[] | null>(null);

    const [syncing, setSyncing] =
        useState(false);

    const [syncError, setSyncError] =
        useState<string | null>(null);

    const requestLock = useRef(false);

    const stream = useCopilotStream();

    const historyQuery = useGetConversationQuery(
        {
            id: activeId ?? "",
            limit: MESSAGE_HISTORY_LIMIT,
        },
        {
            skip: !activeId,
            refetchOnFocus: true,
            refetchOnReconnect: true,
        }
    );

    const [loadHistory] =
        useLazyGetConversationQuery();

    const history = historyQuery.currentData?.data;

    const savedMessages = history?.messages;

    const messages =
        historySnapshot ??
        (
            Array.isArray(savedMessages)
                ? savedMessages
                : []
        );

    const busy =
        stream.isStreaming || syncing;

    const historyLoading =
        Boolean(activeId) &&
        historyQuery.isFetching &&
        !history &&
        !showStream;

    const historyUnavailable =
        Boolean(activeId) &&
        !historyQuery.isFetching &&
        !Array.isArray(savedMessages) &&
        !showStream;

    function clearDraft() {
        setPendingMessage(null);
        setShowStream(false);
        setHistorySnapshot(null);
        setSyncError(null);

        stream.reset();
    }

    function handleNewChat() {
        if (busy || requestLock.current) return;

        clearDraft();

        setActiveId(null);

        setMobileHistoryOpen(false);
    }

    function handleSelectConversation(id: string) {
        if (busy || requestLock.current) return;

        clearDraft();

        setActiveId(id);

        setMobileHistoryOpen(false);
    }

    function handleDeletedConversation(id: string) {
        if (id === activeId) {
            handleNewChat();
        }
    }

    async function synchronizeHistory(id: string) {
        setSyncing(true);

        setSyncError(null);

        try {
            const response = await loadHistory(
                {
                    id,
                    limit: MESSAGE_HISTORY_LIMIT,
                },
                false
            ).unwrap();

            if (!Array.isArray(response.data.messages)) {
                throw new Error(
                    "Unexpected conversation history response."
                );
            }

            setActiveId(id);

            setPendingMessage(null);
            setShowStream(false);
            setHistorySnapshot(null);

            stream.reset();
        } catch {
            setSyncError(
                "The response was saved, but conversation history could not be refreshed."
            );
        } finally {
            setSyncing(false);
        }
    }

    async function handleSend(message: string) {
        const trimmed = message.trim();

        if (
            !trimmed ||
            trimmed.length > MAX_CHAT_MESSAGE_LENGTH ||
            busy ||
            requestLock.current ||
            historyLoading ||
            historyUnavailable ||
            syncError
        ) {
            return;
        }

        requestLock.current = true;

        // Keep a stable snapshot while streaming.
        // This prevents duplicate messages when RTK Query
        // refreshes the saved conversation.
        setHistorySnapshot([...messages]);

        setPendingMessage(trimmed);
        setShowStream(true);

        try {
            const result = await stream.sendMessage({
                message: trimmed,

                ...(activeId
                    ? { conversationId: activeId }
                    : {}),
            });

            if (!result) {
                return;
            }

            setActiveId(result.conversationId);

            await synchronizeHistory(
                result.conversationId
            );
        } finally {
            requestLock.current = false;
        }
    }

    const sidebarProps = {
        activeId,
        disabled: busy,
        onNewChat: handleNewChat,
        onSelect: handleSelectConversation,
        onDeleted: handleDeletedConversation,
    };

    const isEmpty =
        messages.length === 0 &&
        !pendingMessage &&
        !showStream &&
        !historyLoading &&
        !historyUnavailable;

    return (
        <div className="flex h-[calc(100dvh-9rem)] min-h-105 overflow-hidden rounded-xl border bg-background">

            {/* Desktop conversation sidebar */}

            <aside className="hidden w-64 shrink-0 border-r xl:block">
                <ConversationSidebar {...sidebarProps} />
            </aside>

            {/* Main chat area */}

            <section className="flex min-w-0 flex-1 flex-col">

                <header className="flex items-center gap-3 border-b px-4 py-3">

                    <Sheet
                        open={mobileHistoryOpen}
                        onOpenChange={setMobileHistoryOpen}
                    >
                        <SheetTrigger asChild>
                            <Button
                                variant="ghost"
                                size="icon"
                                aria-label="Conversation history"
                                className="xl:hidden"
                            >
                                <History className="size-5" />
                            </Button>
                        </SheetTrigger>

                        <SheetContent
                            side="left"
                            className="w-72 p-0"
                        >
                            <SheetHeader className="sr-only">
                                <SheetTitle>
                                    Conversation history
                                </SheetTitle>

                                <SheetDescription>
                                    Manage your AI financial conversations.
                                </SheetDescription>
                            </SheetHeader>

                            <ConversationSidebar {...sidebarProps} />
                        </SheetContent>
                    </Sheet>

                    <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-teal-500/10 text-teal-500">
                        <Sparkles className="size-5" />
                    </div>

                    <div className="min-w-0 flex-1">

                        <h1 className="truncate font-semibold">
                            {history?.conversation
                                ? getConversationTitle(
                                    history.conversation.title
                                )
                                : "Financial Copilot"}
                        </h1>

                        <p className="truncate text-xs text-muted-foreground">
                            AI-powered financial intelligence
                        </p>

                    </div>

                    {busy && (
                        <Loader2
                            aria-label="Processing"
                            className="size-4 shrink-0 animate-spin text-teal-500"
                        />
                    )}

                </header>

                {/* Chat body */}

                {historyLoading ? (
                    <div
                        role="status"
                        className="flex flex-1 items-center justify-center gap-2 text-sm text-muted-foreground"
                    >
                        <Loader2 className="size-5 animate-spin" />
                        Loading conversation...
                    </div>
                ) : historyUnavailable ? (
                    <div className="p-4">
                        <SectionError
                            title="Unable to load conversation"
                            message="The conversation history is unavailable."
                            onRetry={() =>
                                void historyQuery.refetch()
                            }
                        />
                    </div>
                ) : isEmpty ? (
                    <div className="min-h-0 flex-1 overflow-y-auto">
                        <ChatEmptyState
                            onSelectPrompt={(prompt) =>
                                void handleSend(prompt)
                            }
                        />
                    </div>
                ) : (
                    <ChatMessageList
                        key={activeId ?? "new-chat"}
                        messages={messages}
                        pendingMessage={pendingMessage}
                        stream={stream}
                        showStream={showStream}
                    />
                )}

                {/* Streaming errors */}

                {showStream && stream.error && (
                    <div
                        role="alert"
                        className="mx-4 mb-3 rounded-lg border border-red-500/20 bg-red-500/10 p-3"
                    >
                        <div className="flex items-start gap-2">

                            <AlertCircle className="mt-0.5 size-4 shrink-0 text-red-500" />

                            <div className="flex-1">
                                <p className="text-sm text-red-500">
                                    {stream.error}
                                </p>

                                <p className="mt-1 text-xs text-muted-foreground">
                                    Check conversation history before retrying
                                    if the connection was interrupted.
                                </p>
                            </div>

                        </div>

                        <Button
                            variant="outline"
                            size="sm"
                            disabled={busy}
                            className="mt-3"
                            onClick={() => {
                                if (activeId) {
                                    clearDraft();

                                    void historyQuery.refetch();
                                } else {
                                    handleNewChat();
                                }
                            }}
                        >
                            Dismiss
                        </Button>

                    </div>
                )}

                {/* Cancelled response */}

                {showStream &&
                    stream.status === "cancelled" && (
                        <div className="mx-4 mb-3 rounded-lg border bg-muted/50 p-3 text-sm text-muted-foreground">
                            Response generation stopped.
                            Partial content may not be saved.
                        </div>
                    )}

                {/* History synchronization error */}

                {syncError && (
                    <div
                        role="alert"
                        className="mx-4 mb-3 rounded-lg border border-amber-500/20 bg-amber-500/10 p-3"
                    >
                        <p className="text-sm text-amber-500">
                            {syncError}
                        </p>

                        <Button
                            variant="outline"
                            size="sm"
                            disabled={syncing}
                            className="mt-2 gap-2"
                            onClick={() => {
                                if (activeId) {
                                    void synchronizeHistory(activeId);
                                }
                            }}
                        >
                            <RefreshCw className="size-4" />
                            Refresh history
                        </Button>
                    </div>
                )}

                <ChatComposer
                    onSend={(message) =>
                        void handleSend(message)
                    }
                    onStop={stream.stop}
                    isStreaming={stream.isStreaming}
                    disabled={
                        syncing ||
                        historyLoading ||
                        historyUnavailable ||
                        Boolean(syncError)
                    }
                />

            </section>

        </div>
    );
}