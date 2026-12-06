"use client";

import {
    useCallback,
    useEffect,
    useRef,
    useState,
} from "react";

import { useAppDispatch, useAppStore } from "@/store/hooks";
import { logout } from "@/features/auth/authSlice";
import { baseApi } from "@/store/api/baseApi";

import {
    STREAM_TIMEOUT_MS,
} from "../copilot.constants";

import {
    parseSSEEvent,
    getStreamErrorMessage,
} from "../copilot.utils";

import type {
    ChatRequest,
    ChatResponse,
    StreamState,
    ToolExecution,
} from "../copilot.types";

const INITIAL_STATE: StreamState = {
    status: "idle",
    answer: "",
    tools: [],
    error: null,
    result: null,
};

const API_URL =
    process.env.NEXT_PUBLIC_API_URL ??
    "http://localhost:5000/api/v1";

function parsePayload(
    data: string
): Record<string, unknown> {
    const parsed: unknown = JSON.parse(data);

    if (
        typeof parsed !== "object" ||
        parsed === null ||
        Array.isArray(parsed)
    ) {
        throw new Error("Invalid streaming event payload.");
    }

    return parsed as Record<string, unknown>;
}

function parseDonePayload(
    payload: Record<string, unknown>
): ChatResponse {
    if (
        typeof payload.conversationId !== "string" ||
        typeof payload.answer !== "string"
    ) {
        throw new Error(
            "The server returned an invalid completion event."
        );
    }

    return {
        conversationId: payload.conversationId,

        title:
            typeof payload.title === "string"
                ? payload.title
                : null,

        answer: payload.answer,

        toolsUsed: Array.isArray(payload.toolsUsed)
            ? payload.toolsUsed.filter(
                (tool): tool is string =>
                    typeof tool === "string"
            )
            : [],
    };
}

export function useCopilotStream() {
    const dispatch = useAppDispatch();
    const store = useAppStore();

    const [state, setState] =
        useState<StreamState>(INITIAL_STATE);

    const controllerRef =
        useRef<AbortController | null>(null);

    const mountedRef = useRef(true);

    const updateState = useCallback(
        (
            updater: (
                previous: StreamState
            ) => StreamState
        ) => {
            if (mountedRef.current) {
                setState(updater);
            }
        },
        []
    );

    useEffect(() => {
        mountedRef.current = true;

        return () => {
            mountedRef.current = false;
            controllerRef.current?.abort();
        };
    }, []);

    const stop = useCallback(() => {
        controllerRef.current?.abort();
    }, []);

    const reset = useCallback(() => {
        if (controllerRef.current) {
            return;
        }

        updateState(() => ({
            ...INITIAL_STATE,
            tools: [],
        }));
    }, [updateState]);

    const sendMessage = useCallback(
        async (
            request: ChatRequest
        ): Promise<ChatResponse | null> => {
            // Prevent overlapping requests.
            if (controllerRef.current) {
                return null;
            }

            const startedAuth = store.getState().auth;
            if (!startedAuth.isAuthenticated || !startedAuth.user) return null;
            const expectedUser = startedAuth.user.id;
            const isCurrent = () => store.getState().auth === startedAuth;
            const controller = new AbortController();
            const unsubscribe = store.subscribe(() => {
                if (!isCurrent()) {
                    controller.abort();
                    updateState(() => INITIAL_STATE);
                }
            });

            controllerRef.current = controller;

            let timedOut = false;

            let reader:
                | ReadableStreamDefaultReader<Uint8Array>
                | undefined;

            let finalResult: ChatResponse | null = null;

            let toolCounter = 0;

            let buffer = "";

            const decoder = new TextDecoder();

            const timeoutId = setTimeout(() => {
                timedOut = true;
                controller.abort();
            }, STREAM_TIMEOUT_MS);

            updateState(() => ({
                ...INITIAL_STATE,
                status: "connecting",
                tools: [],
            }));

            function handleFrame(frame: string) {
                if (!isCurrent()) throw new Error("Session changed");
                const parsed = parseSSEEvent(frame);

                if (!parsed) {
                    return;
                }

                const payload = parsePayload(parsed.data);

                switch (parsed.event) {
                    case "token": {
                        // Verify these property names against
                        // ai.streaming.service.ts.
                        const text =
                            payload.text ??
                            payload.delta ??
                            payload.token;

                        if (typeof text !== "string") {
                            throw new Error(
                                "Invalid token event received."
                            );
                        }

                        updateState((previous) => ({
                            ...previous,
                            status: "streaming",
                            answer: previous.answer + text,
                        }));

                        break;
                    }

                    case "reset": {
                        updateState((previous) => ({
                            ...previous,
                            answer: "",
                        }));

                        break;
                    }

                    case "tool_start": {
                        const name =
                            payload.name ??
                            payload.toolName ??
                            payload.tool;

                        if (typeof name !== "string") {
                            throw new Error(
                                "Invalid financial tool event."
                            );
                        }

                        const tool: ToolExecution = {
                            id:
                                typeof payload.callId === "string"
                                    ? payload.callId
                                    : `tool-${++toolCounter}`,

                            name,
                            status: "running",
                        };

                        updateState((previous) => ({
                            ...previous,
                            tools: [...previous.tools, tool],
                        }));

                        break;
                    }

                    case "tool_end": {
                        const name =
                            payload.name ??
                            payload.toolName ??
                            payload.tool;

                        const callId = payload.callId;

                        updateState((previous) => {
                            const index =
                                previous.tools.findIndex(
                                    (tool) =>
                                        tool.status === "running" &&
                                        (
                                            typeof callId === "string"
                                                ? tool.id === callId
                                                : tool.name === name
                                        )
                                );

                            return {
                                ...previous,

                                tools: previous.tools.map(
                                    (tool, currentIndex) =>
                                        currentIndex === index
                                            ? {
                                                ...tool,
                                                status:
                                                    payload.success === false
                                                        ? "failed"
                                                        : "completed",
                                            }
                                            : tool
                                ),
                            };
                        });

                        break;
                    }

                    case "done": {
                        const result = parseDonePayload(payload);

                        finalResult = result;

                        updateState((previous) => ({
                            ...previous,
                            status: "completed",

                            // Backend final answer is authoritative.
                            answer: result.answer,
                            result,

                            tools: previous.tools.map((tool) =>
                                tool.status === "running"
                                    ? {
                                        ...tool,
                                        status: "completed",
                                    }
                                    : tool
                            ),
                        }));

                        break;
                    }

                    case "error": {
                        throw new Error(
                            typeof payload.message === "string"
                                ? payload.message
                                : "AI response generation failed."
                        );
                    }

                    default:
                        // Ignore unknown event types.
                        break;
                }
            }

            function processBuffer() {
                let match: RegExpExecArray | null;

                const separator = /\r\n\r\n|\n\n|\r\r/;

                while (
                    !finalResult &&
                    (match = separator.exec(buffer))
                ) {
                    const frame = buffer.slice(0, match.index);

                    buffer = buffer.slice(
                        match.index + match[0].length
                    );

                    handleFrame(frame);
                }
            }

            try {
                const response = await fetch(
                    `${API_URL}/ai/chat/stream`,
                    {
                        method: "POST",

                        credentials: "include",

                        headers: {
                            "Content-Type": "application/json",
                            Accept: "text/event-stream",
                            "x-auth-mode": "cookie",
                            "x-finpilot-user-id": expectedUser,
                        },

                        body: JSON.stringify(request),

                        signal: controller.signal,

                        cache: "no-store",
                    }
                );

                if (!isCurrent()) return null;
                if (response.status === 401) {
                    dispatch(logout());
                    dispatch(baseApi.util.resetApiState());
                    return null;
                }
                if (!response.ok) {
                    const body = await response
                        .json()
                        .catch(() => null);

                    throw new Error(
                        body?.message ??
                        `Request failed (${response.status}).`
                    );
                }

                if (
                    !response.headers
                        .get("content-type")
                        ?.includes("text/event-stream")
                ) {
                    throw new Error(
                        "The server did not return an SSE response."
                    );
                }

                if (!response.body) {
                    throw new Error(
                        "Streaming is unavailable."
                    );
                }

                reader = response.body.getReader();

                updateState((previous) => ({
                    ...previous,
                    status: "streaming",
                }));

                while (!finalResult) {
                    const { done, value } = await reader.read();

                    if (done) {
                        buffer += decoder.decode();

                        processBuffer();

                        break;
                    }

                    buffer += decoder.decode(value, {
                        stream: true,
                    });

                    processBuffer();
                }

                if (!finalResult) {
                    throw new Error(
                        "The connection closed before the response was completed."
                    );
                }

                return isCurrent() ? finalResult : null;
            } catch (error) {
                if (!isCurrent()) return null;
                // If a valid done event arrived, the exchange
                // has already been completed by the server.
                if (finalResult) {
                    return finalResult;
                }

                const cancelled =
                    controller.signal.aborted && !timedOut;

                updateState((previous) => ({
                    ...previous,

                    status: cancelled
                        ? "cancelled"
                        : "error",

                    error: cancelled
                        ? null
                        : timedOut
                            ? "The AI response timed out. Please try again."
                            : getStreamErrorMessage(error),

                    tools: previous.tools.map((tool) =>
                        tool.status === "running"
                            ? {
                                ...tool,
                                status: cancelled
                                    ? "cancelled"
                                    : "failed",
                            }
                            : tool
                    ),
                }));

                return null;
            } finally {
                unsubscribe();
                clearTimeout(timeoutId);

                if (reader) {
                    await reader.cancel().catch(() => undefined);

                    reader.releaseLock();
                }

                controllerRef.current = null;

                // Refresh history even after a disconnect:
                // the server may have saved an exchange before
                // the browser received the completion event.
                if (isCurrent()) dispatch(
                    baseApi.util.invalidateTags([
                        {
                            type: "Conversation",
                            id: "LIST",
                        },

                        ...(
                            request.conversationId
                                ? [{
                                    type: "Conversation" as const,
                                    id: request.conversationId,
                                }]
                                : []
                        ),
                    ])
                );
            }
        },
        [dispatch, store, updateState]
    );

    return {
        ...state,
        sendMessage,
        stop,
        reset,

        isStreaming:
            state.status === "connecting" ||
            state.status === "streaming",
    };
}