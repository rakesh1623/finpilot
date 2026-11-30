import type { SSEEvent } from "./copilot.types";

import {
    FINANCIAL_TOOL_LABELS,
} from "./copilot.constants";

export function parseSSEEvent(
    frame: string
): SSEEvent | null {
    let event = "message";

    const dataLines: string[] = [];

    for (const line of frame.split(/\r\n|\r|\n/)) {
        if (!line || line.startsWith(":")) {
            continue;
        }

        const separator = line.indexOf(":");

        const field =
            separator === -1
                ? line
                : line.slice(0, separator);

        let value =
            separator === -1
                ? ""
                : line.slice(separator + 1);

        if (value.startsWith(" ")) {
            value = value.slice(1);
        }

        if (field === "event") {
            event = value;
        }

        if (field === "data") {
            dataLines.push(value);
        }
    }

    if (dataLines.length === 0) {
        return null;
    }

    return {
        event,
        data: dataLines.join("\n"),
    };
}

export function getToolLabel(name: string): string {
    return (
        FINANCIAL_TOOL_LABELS[name] ??
        name.replaceAll("_", " ")
    );
}

export function getConversationTitle(
    title: string | null
): string {
    return title?.trim() || "Untitled conversation";
}

export function getStreamErrorMessage(
    error: unknown
): string {
    if (error instanceof Error) {
        return error.message;
    }

    return "Unable to generate a response. Please try again.";
}

export function isStreamActive(status: string) {
    return (
        status === "connecting" ||
        status === "streaming"
    );
}