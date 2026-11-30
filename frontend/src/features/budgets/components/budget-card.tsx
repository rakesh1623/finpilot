
"use client";

import {
    Wallet,
    MoreHorizontal,
    Pencil,
    Trash2,
    AlertTriangle,
} from "lucide-react";

import {
    Card,
    CardContent,
} from "@/components/ui/card";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

import {
    formatCurrency,
    formatPercentage,
} from "@/lib/formatters";

import { MONTHS } from "@/lib/constants";
import { cn } from "@/lib/utils";

import type {
    Budget,
} from "../budget.types";

import {
    BUDGET_STATUS_CONFIG,
    getProgressValue,
} from "../budget.utils";

interface BudgetCardProps {
    budget: Budget;
    onEdit: (budget: Budget) => void;
    onDelete: (budget: Budget) => void;
}

export function BudgetCard({
    budget,
    onEdit,
    onDelete,
}: BudgetCardProps) {
    const config =
        BUDGET_STATUS_CONFIG[budget.status];

    const isExceeded =
        budget.status === "EXCEEDED";

    const progressValue = getProgressValue(
        budget.percentageUsed
    );

    return (
        <Card className="min-w-0">
            <CardContent className="space-y-5">
                <div className="flex items-start gap-3">
                    <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-muted">
                        <Wallet className="size-5 text-muted-foreground" />
                    </div>

                    <div className="min-w-0 flex-1">
                        <h3 className="wrap-break-word font-semibold">
                            {budget.category.name}
                        </h3>

                        <p className="text-xs text-muted-foreground">
                            {MONTHS[budget.month - 1]}{" "}
                            {budget.year}
                        </p>
                    </div>

                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <Button
                                variant="ghost"
                                size="icon"
                                aria-label={`Actions for ${budget.category.name} budget`}
                            >
                                <MoreHorizontal className="size-4" />
                            </Button>
                        </DropdownMenuTrigger>

                        <DropdownMenuContent align="end">
                            <DropdownMenuItem
                                onSelect={() => onEdit(budget)}
                            >
                                <Pencil className="size-4" />
                                Edit limit
                            </DropdownMenuItem>

                            <DropdownMenuItem
                                className="text-destructive focus:text-destructive"
                                onSelect={() => onDelete(budget)}
                            >
                                <Trash2 className="size-4" />
                                Delete budget
                            </DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                </div>

                <Badge
                    variant="outline"
                    className={config.badgeClass}
                >
                    {config.label}
                </Badge>

                <div>
                    <p className="text-xs text-muted-foreground">
                        Amount spent
                    </p>

                    <div className="flex flex-wrap items-baseline gap-2">
                        <p className="text-2xl font-bold tabular-nums">
                            {formatCurrency(budget.spent)}
                        </p>

                        <span className="text-sm text-muted-foreground">
                            / {formatCurrency(budget.monthlyLimit)}
                        </span>
                    </div>
                </div>

                <div className="space-y-2">
                    <div
                        role="progressbar"
                        aria-label={`${budget.category.name} budget utilization`}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={progressValue}
                        aria-valuetext={
                            `${budget.percentageUsed}% utilized`
                        }
                        className="h-2.5 overflow-hidden rounded-full bg-muted"
                    >
                        <div
                            className={cn(
                                "h-full rounded-full transition-all duration-500",
                                config.progressClass
                            )}
                            style={{
                                width: `${progressValue}%`,
                            }}
                        />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <span
                            className={cn(
                                "text-sm font-medium",
                                config.textClass
                            )}
                        >
                            {formatPercentage(
                                budget.percentageUsed
                            )} utilized
                        </span>

                        <span className="text-xs text-muted-foreground">
                            {formatCurrency(
                                Math.abs(Number(budget.remaining))
                            )}{" "}
                            {isExceeded
                                ? "over budget"
                                : "remaining"}
                        </span>
                    </div>
                </div>

                {isExceeded && (
                    <div className="flex items-start gap-2 rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
                        <AlertTriangle className="mt-0.5 size-4 shrink-0" />

                        <p>
                            You have exceeded your monthly
                            spending limit for this category.
                        </p>
                    </div>
                )}
            </CardContent>
        </Card>
    );
}
