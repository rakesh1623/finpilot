
import type {
    Budget,
    BudgetStatus,
    BudgetSummary,
} from "./budget.types";

export const BUDGET_STATUS_CONFIG = {
    ON_TRACK: {
        label: "On track",
        textClass:
            "text-emerald-600 dark:text-emerald-400",
        badgeClass:
            "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
        progressClass: "bg-emerald-500",
    },

    WARNING: {
        label: "Near limit",
        textClass:
            "text-amber-600 dark:text-amber-400",
        badgeClass:
            "border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400",
        progressClass: "bg-amber-500",
    },

    EXCEEDED: {
        label: "Exceeded",
        textClass: "text-destructive",
        badgeClass:
            "border-destructive/30 bg-destructive/10 text-destructive",
        progressClass: "bg-red-500",
    },
} satisfies Record<
    BudgetStatus,
    {
        label: string;
        textClass: string;
        badgeClass: string;
        progressClass: string;
    }
>;

// Convert backend decimal strings into integer paise.
// BigInt avoids floating-point accumulation errors.
function toPaise(value: string): bigint {
    const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(
        value
    );

    if (!match) {
        throw new Error("Invalid monetary value");
    }

    const [, sign, whole, fraction = ""] = match;

    const amount =
        BigInt(whole) * BigInt(100) +
        BigInt(fraction.padEnd(2, "0"));

    return sign === "-" ? -amount : amount;
}

function toDisplayAmount(value: bigint): number {
    return Number(value) / 100;
}

export function calculateBudgetSummary(
    budgets: Budget[]
): BudgetSummary {
    let totalBudgetPaise = BigInt(0);
    let totalSpentPaise = BigInt(0);

    let onTrackCount = 0;
    let warningCount = 0;
    let exceededCount = 0;

    for (const budget of budgets) {
        totalBudgetPaise += toPaise(
            budget.monthlyLimit
        );

        totalSpentPaise += toPaise(
            budget.spent
        );

        if (budget.status === "ON_TRACK") {
            onTrackCount++;
        }

        if (budget.status === "WARNING") {
            warningCount++;
        }

        if (budget.status === "EXCEEDED") {
            exceededCount++;
        }
    }

    const totalBudget = toDisplayAmount(
        totalBudgetPaise
    );

    const totalSpent = toDisplayAmount(
        totalSpentPaise
    );

    const totalRemaining = toDisplayAmount(
        totalBudgetPaise - totalSpentPaise
    );

    const utilization =
        totalBudget > 0
            ? (totalSpent / totalBudget) * 100
            : 0;

    return {
        totalBudget,
        totalSpent,
        totalRemaining,
        utilization,
        totalBudgets: budgets.length,
        onTrackCount,
        warningCount,
        exceededCount,
    };
}

export function getProgressValue(
    percentage: number
): number {
    return Math.min(
        100,
        Math.max(0, percentage)
    );
}

export function getCurrentBudgetPeriod() {
    const now = new Date();

    return {
        month: now.getUTCMonth() + 1,
        year: now.getUTCFullYear(),
    };
}
