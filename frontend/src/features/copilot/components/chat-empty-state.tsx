"use client";

import {
    Sparkles,
    ChartPie,
    Wallet,
    ArrowLeftRight,
    TrendingUp,
    Receipt,
    ChartNoAxesCombined,
} from "lucide-react";

import {
    SUGGESTED_PROMPTS,
} from "../copilot.constants";

const PROMPT_ICONS = [
    ChartPie,
    Wallet,
    ArrowLeftRight,
    TrendingUp,
    Receipt,
    ChartNoAxesCombined,
];

interface ChatEmptyStateProps {
    onSelectPrompt: (prompt: string) => void;
}

export function ChatEmptyState({
    onSelectPrompt,
}: ChatEmptyStateProps) {
    return (
        <div className="flex min-h-full flex-col items-center justify-center px-2 py-10">

            <div className="mb-5 flex size-16 items-center justify-center rounded-2xl bg-teal-500/10 text-teal-500">
                <Sparkles className="size-8" />
            </div>

            <h2 className="text-center text-2xl font-semibold">
                How can I help with your finances?
            </h2>

            <p className="mt-2 max-w-md text-center text-sm text-muted-foreground">
                Get personalized insights based on your
                transactions, spending patterns and monthly budgets.
            </p>

            <div className="mt-8 grid w-full max-w-2xl gap-3 sm:grid-cols-2">

                {SUGGESTED_PROMPTS.map((item, index) => {
                    const Icon = PROMPT_ICONS[index];

                    return (
                        <button
                            key={item.title}
                            type="button"
                            onClick={() => onSelectPrompt(item.prompt)}
                            className="rounded-xl border bg-card p-4 text-left transition-colors hover:border-teal-500/50 hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
                        >
                            <Icon className="mb-3 size-5 text-teal-500" />

                            <div className="text-sm font-medium">
                                {item.title}
                            </div>

                            <div className="mt-1 text-xs text-muted-foreground">
                                {item.description}
                            </div>
                        </button>
                    );
                })}

            </div>
        </div>
    );
}