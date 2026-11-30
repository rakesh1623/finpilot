
import {
    Wallet,
    CreditCard,
    PiggyBank,
    ChartPie,
} from "lucide-react";

import {
    Card,
    CardContent,
} from "@/components/ui/card";

import { Skeleton } from "@/components/ui/skeleton";

import {
    formatCurrency,
    formatPercentage,
} from "@/lib/formatters";

import { cn } from "@/lib/utils";

import type {
    BudgetSummary as BudgetSummaryData,
} from "../budget.types";

interface BudgetSummaryProps {
    summary: BudgetSummaryData;
    isLoading?: boolean;
}

export function BudgetSummary({
    summary,
    isLoading = false,
}: BudgetSummaryProps) {
    const cards = [
        {
            label: "Total budget",
            value: formatCurrency(
                summary.totalBudget
            ),
            description:
                `${summary.totalBudgets} category budgets`,
            icon: Wallet,
            className: "",
        },
        {
            label: "Budgeted spending",
            value: formatCurrency(
                summary.totalSpent
            ),
            description:
                "Spending in budgeted categories",
            icon: CreditCard,
            className: "",
        },
        {
            label: "Net remaining",
            value: formatCurrency(
                summary.totalRemaining
            ),
            description:
                "Combined budget balance",
            icon: PiggyBank,
            className:
                summary.totalRemaining < 0
                    ? "text-destructive"
                    : "text-emerald-600 dark:text-emerald-400",
        },
        {
            label: "Overall utilization",
            value: formatPercentage(
                summary.utilization
            ),
            description:
                `${summary.exceededCount} exceeded budgets`,
            icon: ChartPie,
            className:
                summary.utilization > 100
                    ? "text-destructive"
                    : summary.utilization >= 80
                        ? "text-amber-600 dark:text-amber-400"
                        : "text-emerald-600 dark:text-emerald-400",
        },
    ];

    return (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {cards.map((item) => (
                <Card
                    key={item.label}
                    className="min-w-0"
                >
                    <CardContent className="space-y-3">
                        <div className="flex items-center justify-between gap-2">
                            <p className="text-sm font-medium text-muted-foreground">
                                {item.label}
                            </p>

                            <item.icon className="size-4 shrink-0 text-muted-foreground" />
                        </div>

                        {isLoading ? (
                            <>
                                <Skeleton className="h-8 w-32" />
                                <Skeleton className="h-4 w-40 max-w-full" />
                            </>
                        ) : (
                            <>
                                <p
                                    className={cn(
                                        "wrap-break-word text-2xl font-bold tabular-nums",
                                        item.className
                                    )}
                                >
                                    {item.value}
                                </p>

                                <p className="text-xs text-muted-foreground">
                                    {item.description}
                                </p>
                            </>
                        )}
                    </CardContent>
                </Card>
            ))}
        </div>
    );
}
