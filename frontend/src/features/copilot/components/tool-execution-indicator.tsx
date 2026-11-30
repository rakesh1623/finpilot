"use client";

import {
    CheckCircle2,
    Loader2,
    XCircle,
    CircleStop,
    Wrench,
} from "lucide-react";

import type {
    ToolExecution,
} from "../copilot.types";

import {
    getToolLabel,
} from "../copilot.utils";

interface ToolExecutionIndicatorProps {
    tools: ToolExecution[];
}

export function ToolExecutionIndicator({
    tools,
}: ToolExecutionIndicatorProps) {
    if (tools.length === 0) {
        return null;
    }

    return (
        <div className="mb-4 space-y-2 rounded-xl border bg-muted/30 p-3">

            <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                <Wrench className="size-3.5" />
                Financial analysis
            </div>

            {tools.map((tool) => (
                <div
                    key={tool.id}
                    className="flex items-center gap-2 text-sm"
                >
                    {tool.status === "running" && (
                        <Loader2 className="size-4 shrink-0 animate-spin text-teal-500" />
                    )}

                    {tool.status === "completed" && (
                        <CheckCircle2 className="size-4 shrink-0 text-emerald-500" />
                    )}

                    {tool.status === "failed" && (
                        <XCircle className="size-4 shrink-0 text-red-500" />
                    )}

                    {tool.status === "cancelled" && (
                        <CircleStop className="size-4 shrink-0 text-muted-foreground" />
                    )}

                    <span className="min-w-0">
                        {getToolLabel(tool.name)}
                    </span>

                    <span className="ml-auto text-xs capitalize text-muted-foreground">
                        {tool.status}
                    </span>
                </div>
            ))}

        </div>
    );
}