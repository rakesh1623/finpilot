
import {
    AlertTriangle,
    CircleAlert,
} from "lucide-react";

import {
    Alert,
    AlertTitle,
    AlertDescription,
} from "@/components/ui/alert";

import {
    formatCurrency,
} from "@/lib/formatters";

import type {
    Budget,
} from "../budget.types";

interface BudgetAlertsProps {
    budgets: Budget[];
}

export function BudgetAlerts({
    budgets,
}: BudgetAlertsProps) {
    const exceededBudgets = budgets.filter(
        (budget) =>
            budget.status === "EXCEEDED"
    );

    const warningBudgets = budgets.filter(
        (budget) =>
            budget.status === "WARNING"
    );

    if (
        exceededBudgets.length === 0 &&
        warningBudgets.length === 0
    ) {
        return null;
    }

    return (
        <div className="space-y-3">
            {exceededBudgets.length > 0 && (
                <Alert variant="destructive">
                    <AlertTriangle className="size-4" />

                    <AlertTitle>
                        Overspending detected
                    </AlertTitle>

                    <AlertDescription>
                        <p>
                            {exceededBudgets.length}{" "}
                            {exceededBudgets.length === 1
                                ? "category has"
                                : "categories have"}{" "}
                            exceeded the monthly budget.
                        </p>

                        <ul className="mt-2 list-disc space-y-1 pl-4">
                            {exceededBudgets.map((budget) => (
                                <li key={budget.id}>
                                    <span className="font-medium">
                                        {budget.category.name}
                                    </span>
                                    {" — "}
                                    {formatCurrency(
                                        Math.abs(Number(budget.remaining))
                                    )}{" "}
                                    over budget
                                </li>
                            ))}
                        </ul>
                    </AlertDescription>
                </Alert>
            )}

            {warningBudgets.length > 0 && (
                <Alert className="border-amber-500/30 bg-amber-500/5 text-amber-700 dark:text-amber-400">
                    <CircleAlert className="size-4" />

                    <AlertTitle>
                        Approaching budget limits
                    </AlertTitle>

                    <AlertDescription className="text-amber-700 dark:text-amber-400">
                        <p>
                            {warningBudgets.length}{" "}
                            {warningBudgets.length === 1
                                ? "category has"
                                : "categories have"}{" "}
                            utilized at least 80% of
                            the monthly budget.
                        </p>

                        <ul className="mt-2 list-disc space-y-1 pl-4">
                            {warningBudgets.map((budget) => (
                                <li key={budget.id}>
                                    <span className="font-medium">
                                        {budget.category.name}
                                    </span>
                                    {" — "}
                                    {budget.percentageUsed.toFixed(1)}%
                                    utilized
                                </li>
                            ))}
                        </ul>
                    </AlertDescription>
                </Alert>
            )}
        </div>
    );
}
