
"use client";

import { useState } from "react";

import {
    Plus,
    RefreshCw,
    Wallet,
} from "lucide-react";

import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

import {
    PageHeader,
} from "@/components/shared/page-header";

import {
    EmptyState,
} from "@/components/shared/empty-state";

import {
    SectionError,
} from "@/components/shared/section-error";

import {
    ConfirmationDialog,
} from "@/components/shared/confirmation-dialog";

import {
    useGetBudgetsQuery,
    useDeleteBudgetMutation,
} from "../budgetApi";

import type {
    Budget,
} from "../budget.types";

import {
    calculateBudgetSummary,
    getCurrentBudgetPeriod,
} from "../budget.utils";

import {
    BudgetFilters,
    type BudgetFilterValues,
} from "./budget-filters";

import {
    BudgetSummary,
} from "./budget-summary";

import {
    BudgetCard,
} from "./budget-card";

import {
    BudgetAlerts,
} from "./budget-alerts";

import {
    BudgetDialog,
} from "./budget-dialog";

import {
    getApiErrorMessage,
} from "@/lib/api-error";

import { MONTHS } from "@/lib/constants";

export function BudgetsPage() {
    const [filters, setFilters] =
        useState<BudgetFilterValues>(() => ({
            ...getCurrentBudgetPeriod(),
            status: "ALL",
        }));

    const [dialogOpen, setDialogOpen] =
        useState(false);

    const [editingBudget, setEditingBudget] =
        useState<Budget | null>(null);

    const [deletingBudget, setDeletingBudget] =
        useState<Budget | null>(null);

    const period = {
        month: filters.month,
        year: filters.year,
    };

    const budgetsQuery = useGetBudgetsQuery(
        period,
        {
            refetchOnFocus: true,
            refetchOnReconnect: true,
            refetchOnMountOrArgChange: 60,
        }
    );

    const [deleteBudget, deleteState] =
        useDeleteBudgetMutation();

    const budgets =
        budgetsQuery.currentData?.data.budgets ?? [];

    const isInitialLoading =
        budgetsQuery.isFetching &&
        !budgetsQuery.currentData;

    const summary =
        calculateBudgetSummary(budgets);

    const visibleBudgets = budgets
        .filter(
            (budget) =>
                filters.status === "ALL" ||
                budget.status === filters.status
        )
        .sort(
            (a, b) =>
                b.percentageUsed - a.percentageUsed
        );

    function handleAdd() {
        setEditingBudget(null);
        setDialogOpen(true);
    }

    function handleEdit(budget: Budget) {
        setEditingBudget(budget);
        setDialogOpen(true);
    }

    async function handleDelete() {
        if (!deletingBudget) return;

        try {
            await deleteBudget(
                deletingBudget.id
            ).unwrap();

            toast.success("Budget deleted");

            setDeletingBudget(null);
        } catch (error) {
            toast.error(
                getApiErrorMessage(error)
            );
        }
    }

    return (
        <div className="min-w-0 space-y-6">
            <PageHeader
                title="Budgets"
                description="Plan your monthly spending and monitor financial limits."
                actions={
                    <>
                        <Button
                            variant="outline"
                            size="icon"
                            aria-label="Refresh budgets"
                            disabled={budgetsQuery.isFetching}
                            onClick={() =>
                                void budgetsQuery.refetch()
                            }
                        >
                            <RefreshCw
                                className={
                                    budgetsQuery.isFetching
                                        ? "size-4 animate-spin"
                                        : "size-4"
                                }
                            />
                        </Button>

                        <Button
                            disabled={
                                budgetsQuery.isFetching ||
                                budgetsQuery.isError ||
                                !budgetsQuery.currentData
                            }
                            onClick={handleAdd}
                        >
                            <Plus className="size-4" />
                            Create budget
                        </Button>
                    </>
                }
            />

            <BudgetFilters
                filters={filters}
                onChange={setFilters}
            />

            {budgetsQuery.isError ? (
                <SectionError
                    title="Unable to load budgets"
                    message={getApiErrorMessage(
                        budgetsQuery.error
                    )}
                    onRetry={() =>
                        void budgetsQuery.refetch()
                    }
                />
            ) : (
                <>
                    <BudgetSummary
                        summary={summary}
                        isLoading={isInitialLoading}
                    />

                    {!isInitialLoading && (
                        <BudgetAlerts budgets={budgets} />
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                            <h2 className="text-lg font-semibold">
                                Category budgets
                            </h2>

                            <p className="text-sm text-muted-foreground">
                                {MONTHS[filters.month - 1]}{" "}
                                {filters.year}
                            </p>
                        </div>

                        {!isInitialLoading && (
                            <span className="text-sm text-muted-foreground">
                                {visibleBudgets.length} of{" "}
                                {budgets.length} budgets
                            </span>
                        )}
                    </div>

                    {isInitialLoading ? (
                        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                            {Array.from({ length: 6 }).map(
                                (_, index) => (
                                    <Skeleton
                                        key={index}
                                        className="h-64 rounded-xl"
                                    />
                                )
                            )}
                        </div>
                    ) : visibleBudgets.length === 0 ? (
                        <div className="space-y-4 rounded-xl border bg-card p-4">
                            <EmptyState
                                icon={Wallet}
                                title={
                                    budgets.length === 0
                                        ? "No budgets yet"
                                        : "No matching budgets"
                                }
                                description={
                                    budgets.length === 0
                                        ? "Create a monthly budget to start tracking your spending."
                                        : "Change the budget status filter to see more results."
                                }
                            />

                            <div className="flex justify-center">
                                {budgets.length === 0 ? (
                                    <Button
                                        disabled={budgetsQuery.isFetching}
                                        onClick={handleAdd}
                                    >
                                        <Plus className="size-4" />
                                        Create your first budget
                                    </Button>
                                ) : (
                                    <Button
                                        variant="outline"
                                        onClick={() =>
                                            setFilters((previous) => ({
                                                ...previous,
                                                status: "ALL",
                                            }))
                                        }
                                    >
                                        Show all budgets
                                    </Button>
                                )}
                            </div>
                        </div>
                    ) : (
                        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                            {visibleBudgets.map((budget) => (
                                <BudgetCard
                                    key={budget.id}
                                    budget={budget}
                                    onEdit={handleEdit}
                                    onDelete={setDeletingBudget}
                                />
                            ))}
                        </div>
                    )}
                </>
            )}

            <BudgetDialog
                open={dialogOpen}
                onOpenChange={setDialogOpen}
                budget={editingBudget}
                period={period}
                existingBudgets={budgets}
            />

            <ConfirmationDialog
                open={Boolean(deletingBudget)}
                onOpenChange={(open) => {
                    if (!open) {
                        setDeletingBudget(null);
                    }
                }}
                title="Delete budget?"
                description={`The ${deletingBudget?.category.name ?? ""} budget for ${deletingBudget
                        ? MONTHS[deletingBudget.month - 1]
                        : ""
                    } ${deletingBudget?.year ?? ""} will be permanently removed. Existing transactions will not be deleted.`}
                confirmLabel="Delete budget"
                isLoading={deleteState.isLoading}
                onConfirm={handleDelete}
            />
        </div>
    );
}
