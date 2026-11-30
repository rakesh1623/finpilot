
"use client";

import {
    ArrowDownLeft,
    ArrowUpRight,
    ArrowLeftRight,
    MoreHorizontal,
    Pencil,
    Trash2,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";

import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from "@/components/ui/table";

import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

import {
    EmptyState,
} from "@/components/shared/empty-state";

import {
    formatCurrency,
    formatTransactionDate,
} from "@/lib/formatters";

import { cn } from "@/lib/utils";

import type {
    Transaction,
} from "../transaction.types";

interface TransactionTableProps {
    transactions: Transaction[];
    isLoading: boolean;
    onEdit: (transaction: Transaction) => void;
    onDelete: (transaction: Transaction) => void;
}

export function TransactionTable({
    transactions,
    isLoading,
    onEdit,
    onDelete,
}: TransactionTableProps) {
    if (isLoading) {
        return (
            <div className="space-y-4 rounded-xl border p-4">
                {Array.from({ length: 6 }).map(
                    (_, index) => (
                        <Skeleton
                            key={index}
                            className="h-14 w-full"
                        />
                    )
                )}
            </div>
        );
    }

    if (transactions.length === 0) {
        return (
            <div className="rounded-xl border bg-card">
                <EmptyState
                    icon={ArrowLeftRight}
                    title="No transactions found"
                    description="Add a transaction or change your filters to see more results."
                />
            </div>
        );
    }

    return (
        <div className="min-w-0 overflow-hidden rounded-xl border bg-card">
            <Table>
                <TableHeader>
                    <TableRow>
                        <TableHead>Transaction</TableHead>

                        <TableHead className="hidden lg:table-cell">
                            Category
                        </TableHead>

                        <TableHead className="hidden md:table-cell">
                            Type
                        </TableHead>

                        <TableHead className="hidden sm:table-cell">
                            Date
                        </TableHead>

                        <TableHead className="text-right">
                            Amount
                        </TableHead>

                        <TableHead className="w-10">
                            <span className="sr-only">
                                Actions
                            </span>
                        </TableHead>
                    </TableRow>
                </TableHeader>

                <TableBody>
                    {transactions.map((transaction) => {
                        const isIncome =
                            transaction.type === "INCOME";

                        const Icon = isIncome
                            ? ArrowDownLeft
                            : ArrowUpRight;

                        return (
                            <TableRow key={transaction.id}>
                                <TableCell>
                                    <div className="flex items-center gap-3">
                                        <div
                                            className={cn(
                                                "hidden size-10 shrink-0 items-center justify-center rounded-xl sm:flex",
                                                isIncome
                                                    ? "bg-emerald-500/10 text-emerald-500"
                                                    : "bg-muted text-muted-foreground"
                                            )}
                                        >
                                            <Icon className="size-5" />
                                        </div>

                                        <div className="min-w-0">
                                            <p
                                                title={transaction.description}
                                                className="max-w-28.75 truncate font-medium sm:max-w-50 xl:max-w-65"
                                            >
                                                {transaction.description}
                                            </p>

                                            <p className="max-w-28.75 truncate text-xs text-muted-foreground sm:max-w-50">
                                                {transaction.merchant ??
                                                    transaction.category?.name ??
                                                    "Uncategorized"}
                                            </p>

                                            <p className="text-xs text-muted-foreground sm:hidden">
                                                {formatTransactionDate(
                                                    transaction.transactionDate
                                                )}
                                            </p>
                                        </div>
                                    </div>
                                </TableCell>

                                <TableCell className="hidden lg:table-cell">
                                    {transaction.category?.name ??
                                        "Uncategorized"}
                                </TableCell>

                                <TableCell className="hidden md:table-cell">
                                    <Badge
                                        variant="outline"
                                        className={
                                            isIncome
                                                ? "border-emerald-500/30 text-emerald-500"
                                                : ""
                                        }
                                    >
                                        {isIncome ? "Income" : "Expense"}
                                    </Badge>
                                </TableCell>

                                <TableCell className="hidden text-muted-foreground sm:table-cell">
                                    {formatTransactionDate(
                                        transaction.transactionDate
                                    )}
                                </TableCell>

                                <TableCell
                                    className={cn(
                                        "whitespace-nowrap text-right font-semibold tabular-nums",
                                        isIncome &&
                                        "text-emerald-600 dark:text-emerald-400"
                                    )}
                                >
                                    {isIncome ? "+" : "−"}

                                    {formatCurrency(
                                        transaction.amount,
                                        transaction.currency
                                    )}
                                </TableCell>

                                <TableCell>
                                    <DropdownMenu>
                                        <DropdownMenuTrigger asChild>
                                            <Button
                                                variant="ghost"
                                                size="icon"
                                                aria-label={`Actions for ${transaction.description}`}
                                            >
                                                <MoreHorizontal className="size-4" />
                                            </Button>
                                        </DropdownMenuTrigger>

                                        <DropdownMenuContent align="end">
                                            <DropdownMenuItem
                                                onSelect={() =>
                                                    onEdit(transaction)
                                                }
                                            >
                                                <Pencil className="size-4" />
                                                Edit
                                            </DropdownMenuItem>

                                            <DropdownMenuItem
                                                className="text-destructive focus:text-destructive"
                                                onSelect={() =>
                                                    onDelete(transaction)
                                                }
                                            >
                                                <Trash2 className="size-4" />
                                                Delete
                                            </DropdownMenuItem>
                                        </DropdownMenuContent>
                                    </DropdownMenu>
                                </TableCell>
                            </TableRow>
                        );
                    })}
                </TableBody>
            </Table>
        </div>
    );
}
