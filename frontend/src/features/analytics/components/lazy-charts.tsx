"use client";

import dynamic from "next/dynamic";

import { Skeleton } from "@/components/ui/skeleton";

function ChartLoading() {
    return (
        <div
            role="status"
            aria-label="Loading chart"
            className="rounded-xl border bg-card p-6"
        >
            <Skeleton className="mb-3 h-5 w-40" />
            <Skeleton className="mb-6 h-4 w-56 max-w-full" />
            <Skeleton className="h-[280px] w-full" />
        </div>
    );
}

export const LazyMonthlyTrends = dynamic(
    () =>
        import("./monthly-trends").then(
            (module) => module.MonthlyTrends
        ),
    {
        ssr: false,
        loading: ChartLoading,
    }
);

export const LazySpendingBreakdown = dynamic(
    () =>
        import("./spending-breakdown").then(
            (module) => module.SpendingBreakdown
        ),
    {
        ssr: false,
        loading: ChartLoading,
    }
);