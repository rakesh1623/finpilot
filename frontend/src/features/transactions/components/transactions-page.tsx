
"use client";

import {
    memo,
    useCallback,
    useState,
} from "react";

import {
    Plus,
    RefreshCw,
} from "lucide-react";

import { toast } from "sonner";

import { Button } from "@/components/ui/button";

import {
    PageHeader,
} from "@/components/shared/page-header";

import {
    SectionError,
} from "@/components/shared/section-error";

import {
    ConfirmationDialog,
} from "@/components/shared/confirmation-dialog";

import {
    PaginationControls,
} from "@/components/shared/pagination-controls";

import {
    useDebounce,
} from "@/hooks/use-debounce";

import {
    useGetCategoriesQuery,
} from "@/features/categories/categoryApi";

import {
    useGetTransactionsQuery,
    useDeleteTransactionMutation,
} from "../transactionApi";

import {
    TransactionFilters,
    DEFAULT_TRANSACTION_FILTERS,
    type TransactionFilterValues,
} from "./transaction-filters";

import {
    TransactionTable,
} from "./transaction-table";

import {
    TransactionDialog,
} from "./transaction-dialog";

import type {
    Transaction,
    TransactionQuery,
} from "../transaction.types";

import {
    getApiErrorMessage,
} from "@/lib/api-error";

const MemoTransactionTable = memo(TransactionTable);
const EMPTY_TRANSACTIONS: Transaction[] = [];

export function TransactionsPage() {
    const [filters, setFilters] =
        useState<TransactionFilterValues>({
            ...DEFAULT_TRANSACTION_FILTERS,
        });

    const [page, setPage] = useState(1);

    const [dialogOpen, setDialogOpen] =
        useState(false);

    const [editingTransaction, setEditingTransaction] =
        useState<Transaction | null>(null);

    const [deletingTransaction, setDeletingTransaction] =
        useState<Transaction | null>(null);

    const debouncedSearch = useDebounce(
        filters.search.trim(),
        400
    );

    const isSearchPending =
        filters.search.trim() !== debouncedSearch;

    const invalidDateRange =
        Boolean(filters.from && filters.to) &&
        filters.from > filters.to;

    const queryParams: TransactionQuery = {
        page,
        limit: filters.limit,
        sort: filters.sort,

        ...(debouncedSearch
            ? { search: debouncedSearch }
            : {}),

        ...(filters.type !== "ALL"
            ? { type: filters.type }
            : {}),

        ...(filters.categoryId
            ? { categoryId: filters.categoryId }
            : {}),

        ...(filters.from
            ? {
                from: `${filters.from}T00:00:00.000Z`,
            }
            : {}),

        ...(filters.to
            ? {
                to: `${filters.to}T23:59:59.999Z`,
            }
            : {}),
    };

    const transactionsQuery =
        useGetTransactionsQuery(queryParams, {
            skip: invalidDateRange || isSearchPending,
            refetchOnFocus: true,
            refetchOnReconnect: true,
            refetchOnMountOrArgChange: 60,
        });

    const categoriesQuery =
        useGetCategoriesQuery({});

    const [deleteTransaction, deleteState] =
        useDeleteTransactionMutation();

    const data =
        transactionsQuery.currentData?.data;

    const transactions =
        data?.transactions ?? EMPTY_TRANSACTIONS;

    const pagination = data?.pagination;

    const categories =
        categoriesQuery.currentData?.data.categories ?? [];

    function handleFiltersChange(
        nextFilters: TransactionFilterValues
    ) {
        setFilters(nextFilters);
        setPage(1);
    }

    function handleAdd() {
        setEditingTransaction(null);
        setDialogOpen(true);
    }

    const handleEdit = useCallback((transaction: Transaction) => {
        setEditingTransaction(transaction);
        setDialogOpen(true);
    }, []);

    async function handleDelete() {
        if (!deletingTransaction) return;

        try {
            await deleteTransaction(
                deletingTransaction.id
            ).unwrap();

            if (pagination) {
                const remainingRecords =
                    Math.max(0, pagination.total - 1);
                const lastPage = Math.max(
                    1,
                    Math.ceil(
                        remainingRecords / pagination.limit
                    )
                );

                setPage((currentPage) =>
                    Math.min(currentPage, lastPage)
                );
            }

            toast.success("Transaction deleted");

            setDeletingTransaction(null);
        } catch (error) {
            toast.error(getApiErrorMessage(error));
        }
    }

    return (
        <div className="min-w-0 space-y-6">
            <PageHeader
                title="Transactions"
                description="Manage your income and expenses."
                actions={
                    <>
                        <Button
                            variant="outline"
                            size="icon"
                            aria-label="Refresh transactions"
                            disabled={
                                transactionsQuery.isFetching ||
                                transactionsQuery.isUninitialized ||
                                invalidDateRange ||
                                isSearchPending
                            }
                            onClick={() =>
                                void transactionsQuery.refetch()
                            }
                        >
                            <RefreshCw
                                className={
                                    transactionsQuery.isFetching
                                        ? "size-4 animate-spin"
                                        : "size-4"
                                }
                            />
                        </Button>

                        <Button onClick={handleAdd}>
                            <Plus className="size-4" />
                            Add transaction
                        </Button>
                    </>
                }
            />

            <TransactionFilters
                filters={filters}
                categories={categories}
                onChange={handleFiltersChange}
            />

            {categoriesQuery.isError && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3">
                    <p className="text-sm text-destructive">
                        Category filters could not be loaded.
                    </p>

                    <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                            void categoriesQuery.refetch()
                        }
                    >
                        Retry categories
                    </Button>
                </div>
            )}

            {invalidDateRange ? (
                <p className="rounded-lg border p-4 text-sm text-muted-foreground">
                    Correct the date range to view transactions.
                </p>
            ) : isSearchPending ? (
                <MemoTransactionTable
                    transactions={EMPTY_TRANSACTIONS}
                    isLoading
                    onEdit={handleEdit}
                    onDelete={setDeletingTransaction}
                />
            ) : transactionsQuery.isError ? (
                <SectionError
                    title="Unable to load transactions"
                    message={getApiErrorMessage(
                        transactionsQuery.error
                    )}
                    onRetry={() =>
                        void transactionsQuery.refetch()
                    }
                />
            ) : (
                <>
                    <MemoTransactionTable
                        transactions={transactions}
                        isLoading={
                            transactionsQuery.isFetching &&
                            !transactionsQuery.currentData
                        }
                        onEdit={handleEdit}
                        onDelete={setDeletingTransaction}
                    />

                    {pagination &&
                        page <= Math.max(
                            1,
                            pagination.totalPages
                        ) && (
                            <PaginationControls
                                pagination={pagination}
                                onPageChange={setPage}
                                disabled={
                                    transactionsQuery.isFetching
                                }
                            />
                        )}
                </>
            )}

            <TransactionDialog
                open={dialogOpen}
                onOpenChange={setDialogOpen}
                transaction={editingTransaction}
            />

            <ConfirmationDialog
                open={Boolean(deletingTransaction)}
                onOpenChange={(open) => {
                    if (!open) {
                        setDeletingTransaction(null);
                    }
                }}
                title="Delete transaction?"
                description={`"${deletingTransaction?.description ?? ""}" will be permanently deleted. Your financial analytics and budget utilization will be updated. This action cannot be undone.`}
                confirmLabel="Delete transaction"
                isLoading={deleteState.isLoading}
                onConfirm={handleDelete}
            />
        </div>
    );
}
