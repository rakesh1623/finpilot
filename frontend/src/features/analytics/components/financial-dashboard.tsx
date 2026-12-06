
"use client";

import { memo, useCallback, useState } from "react";

import {
    RefreshCw,
} from "lucide-react";

import { Button } from "@/components/ui/button";

import {
    PageHeader,
} from "@/components/shared/page-header";

import {
    useAppSelector,
} from "@/store/hooks";

import {
    useGetFinancialOverviewQuery,
    useGetCategoryAnalyticsQuery,
    useGetMonthlyTrendsQuery,
    useGetBudgetAnalyticsQuery,
    useGetRecentTransactionsQuery,
} from "../analyticsApi";

import {
    getCurrentPeriod,
    getPeriodLabel,
} from "../analytics.utils";

import type {
    AnalyticsPeriod,
} from "../analytics.types";

import {
    DashboardFilters,
} from "./dashboard-filters";

import {
    FinancialSummary,
} from "./financial-summary";

// import {
//     SpendingBreakdown,
// } from "./spending-breakdown";

// import {
//     MonthlyTrends,
// } from "./monthly-trends";
import {
    LazyMonthlyTrends,
    LazySpendingBreakdown,
} from "./lazy-charts";
import {
    BudgetUtilization,
} from "./budget-utilization";

import {
    RecentTransactions,
} from "./recent-transactions";

import {
    CashFlowSummary,
} from "./cash-flow-summary";

const MemoFinancialSummary = memo(FinancialSummary);
const MemoCashFlowSummary = memo(CashFlowSummary);
const MemoLazyMonthlyTrends = memo(LazyMonthlyTrends);
const MemoLazySpendingBreakdown = memo(LazySpendingBreakdown);
const MemoBudgetUtilization = memo(BudgetUtilization);
const MemoRecentTransactions = memo(RecentTransactions);
const MemoDashboardFilters = memo(DashboardFilters);

const QUERY_OPTIONS = {
    refetchOnFocus: true,
    refetchOnReconnect: true,
    refetchOnMountOrArgChange: 60,
};

export function FinancialDashboard() {
    const user = useAppSelector(
        (state) => state.auth.user
    );

    const [period, setPeriod] =
        useState<AnalyticsPeriod>(
            getCurrentPeriod
        );

    const [trendMonths, setTrendMonths] =
        useState(6);

    const overviewQuery =
        useGetFinancialOverviewQuery(
            period,
            QUERY_OPTIONS
        );

    const categoriesQuery =
        useGetCategoryAnalyticsQuery(
            period,
            QUERY_OPTIONS
        );

    const trendsQuery =
        useGetMonthlyTrendsQuery(
            {
                months: trendMonths,
            },
            QUERY_OPTIONS
        );

    const budgetsQuery =
        useGetBudgetAnalyticsQuery(
            period,
            QUERY_OPTIONS
        );

    const recentQuery =
        useGetRecentTransactionsQuery(
            {
                limit: 5,
            },
            QUERY_OPTIONS
        );

    const { refetch: refetchOverview } = overviewQuery;
    const retryOverview = useCallback(() => { void refetchOverview(); }, [refetchOverview]);
    const { refetch: refetchCategories } = categoriesQuery;
    const retryCategories = useCallback(() => { void refetchCategories(); }, [refetchCategories]);
    const { refetch: refetchTrends } = trendsQuery;
    const retryTrends = useCallback(() => { void refetchTrends(); }, [refetchTrends]);
    const { refetch: refetchBudgets } = budgetsQuery;
    const retryBudgets = useCallback(() => { void refetchBudgets(); }, [refetchBudgets]);
    const { refetch: refetchRecent } = recentQuery;
    const retryRecent = useCallback(() => { void refetchRecent(); }, [refetchRecent]);

    const isRefreshing =
        overviewQuery.isFetching ||
        categoriesQuery.isFetching ||
        trendsQuery.isFetching ||
        budgetsQuery.isFetching ||
        recentQuery.isFetching;

    const firstName =
        user?.name.trim().split(/\s+/)[0] ??
        "there";

    const periodLabel =
        getPeriodLabel(period);

    function refreshDashboard() {
        void Promise.allSettled([
            overviewQuery.refetch(),
            categoriesQuery.refetch(),
            trendsQuery.refetch(),
            budgetsQuery.refetch(),
            recentQuery.refetch(),
        ]);
    }

    return (
        <div className="space-y-6">
            <PageHeader
                title="Dashboard"
                description={`Welcome back, ${firstName}. Here's your financial overview.`}
                actions={
                    <>
                        <MemoDashboardFilters
                            period={period}
                            onChange={setPeriod}
                        />

                        <Button
                            variant="outline"
                            size="icon"
                            disabled={isRefreshing}
                            onClick={refreshDashboard}
                            aria-label="Refresh dashboard"
                            title="Refresh dashboard"
                        >
                            <RefreshCw
                                className={
                                    isRefreshing
                                        ? "size-4 animate-spin"
                                        : "size-4"
                                }
                            />
                        </Button>
                    </>
                }
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-medium text-muted-foreground">
                    Financial summary — {periodLabel}
                </p>

                <p className="text-xs text-muted-foreground">
                    Analytics currency: INR
                </p>
            </div>

            <MemoFinancialSummary
                period={period}
                data={
                    overviewQuery.currentData?.data
                }
                isLoading={
                    overviewQuery.isFetching &&
                    !overviewQuery.currentData
                }
                isError={overviewQuery.isError}
                error={overviewQuery.error}
                onRetry={retryOverview}
            />

            {overviewQuery.currentData?.data.cashFlow && (
                <MemoCashFlowSummary
                    data={
                        overviewQuery.currentData.data.cashFlow
                    }
                />
            )}

            <MemoLazyMonthlyTrends
                data={
                    trendsQuery.currentData?.data
                }
                months={trendMonths}
                onMonthsChange={setTrendMonths}
                isLoading={
                    trendsQuery.isFetching &&
                    !trendsQuery.currentData
                }
                isError={trendsQuery.isError}
                error={trendsQuery.error}
                onRetry={retryTrends}
            />

            <div className="grid min-w-0 gap-6 xl:grid-cols-2">
                <MemoLazySpendingBreakdown
                    data={
                        categoriesQuery.currentData?.data
                    }
                    isLoading={
                        categoriesQuery.isFetching &&
                        !categoriesQuery.currentData
                    }
                    isError={categoriesQuery.isError}
                    error={categoriesQuery.error}
                    onRetry={retryCategories}
                />

                <MemoBudgetUtilization
                    data={
                        budgetsQuery.currentData?.data
                    }
                    isLoading={
                        budgetsQuery.isFetching &&
                        !budgetsQuery.currentData
                    }
                    isError={budgetsQuery.isError}
                    error={budgetsQuery.error}
                    onRetry={retryBudgets}
                />
            </div>

            <MemoRecentTransactions
                data={recentQuery.currentData?.data.transactions}
                isLoading={
                    recentQuery.isFetching &&
                    !recentQuery.currentData
                }
                isError={recentQuery.isError}
                error={recentQuery.error}
                onRetry={retryRecent}
            />

            <p className="text-center text-xs text-muted-foreground">
                Financial analytics are based on your
                recorded INR transactions. Recent
                activity includes all recorded
                currencies.
            </p>
        </div>
    );
}
