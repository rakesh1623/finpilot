
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from "@/components/ui/table";

import { Skeleton } from "@/components/ui/skeleton";

import {
    formatCurrency,
    formatTransactionDate,
} from "@/lib/formatters";

import {
    getRawValue,
} from "../import.utils";

import {
    ImportStatusBadge,
} from "./import-status-badge";

import type {
    ImportRow,
} from "../import.types";

interface ImportRowsTableProps {
    rows: ImportRow[];
    isLoading?: boolean;
    categoryNames: Map<string, string>;
}

export function ImportRowsTable({
    rows,
    isLoading = false,
    categoryNames,
}: ImportRowsTableProps) {
    if (isLoading) {
        return (
            <div className="space-y-3">
                {Array.from({
                    length: 5,
                }).map((_, index) => (
                    <Skeleton
                        key={index}
                        className="h-16 w-full"
                    />
                ))}
            </div>
        );
    }

    if (rows.length === 0) {
        return (
            <div className="py-12 text-center">
                <p className="font-medium">
                    No matching rows
                </p>

                <p className="text-sm text-muted-foreground">
                    Try selecting a different status.
                </p>
            </div>
        );
    }

    return (
        <div className="overflow-x-auto">
            <Table>
                <TableHeader>
                    <TableRow>
                        <TableHead>Row</TableHead>
                        <TableHead>Date</TableHead>
                        <TableHead>Transaction</TableHead>
                        <TableHead>Category</TableHead>
                        <TableHead>Type</TableHead>

                        <TableHead className="text-right">
                            Amount
                        </TableHead>

                        <TableHead>Status</TableHead>
                        <TableHead>Details</TableHead>
                    </TableRow>
                </TableHeader>

                <TableBody>
                    {rows.map((row) => {
                        const normalized =
                            row.normalizedData;

                        const description =
                            normalized?.description ??
                            getRawValue(
                                row.rawData,
                                "description"
                            );

                        const merchant =
                            normalized?.merchant ??
                            getRawValue(
                                row.rawData,
                                "merchant"
                            );

                        const categoryName =
                            (
                                normalized?.categoryId
                                    ? categoryNames.get(
                                        normalized.categoryId
                                    )
                                    : undefined
                            ) ??
                            normalized?.category ??
                            getRawValue(
                                row.rawData,
                                "category"
                            );

                        const type =
                            normalized?.type ??
                            getRawValue(
                                row.rawData,
                                "type"
                            );

                        const date =
                            normalized?.date
                                ? formatTransactionDate(
                                    normalized.date
                                )
                                : getRawValue(
                                    row.rawData,
                                    "date"
                                );

                        return (
                            <TableRow key={row.id}>
                                <TableCell className="text-muted-foreground">
                                    {row.rowNumber}
                                </TableCell>

                                <TableCell className="whitespace-nowrap">
                                    {date}
                                </TableCell>

                                <TableCell>
                                    <div className="min-w-40 max-w-64">
                                        <p className="wrap-break-word font-medium">
                                            {description}
                                        </p>

                                        <p className="wrap-break-word text-xs text-muted-foreground">
                                            {merchant}
                                        </p>
                                    </div>
                                </TableCell>

                                <TableCell>
                                    {categoryName}
                                </TableCell>

                                <TableCell>
                                    <span
                                        className={
                                            type === "INCOME"
                                                ? "text-emerald-600 dark:text-emerald-400"
                                                : "text-muted-foreground"
                                        }
                                    >
                                        {type}
                                    </span>
                                </TableCell>

                                <TableCell className="whitespace-nowrap text-right font-medium tabular-nums">
                                    {normalized?.amount != null
                                        ? formatCurrency(
                                            normalized.amount,
                                            normalized.currency ?? "INR"
                                        )
                                        : getRawValue(
                                            row.rawData,
                                            "amount"
                                        )}
                                </TableCell>

                                <TableCell>
                                    <ImportStatusBadge
                                        status={row.status}
                                    />
                                </TableCell>

                                <TableCell>
                                    <p
                                        className={
                                            row.status === "REJECTED"
                                                ? "min-w-40 max-w-72 wrap-break-word text-xs text-destructive"
                                                : "min-w-32 max-w-72 wrap-break-word text-xs text-muted-foreground"
                                        }
                                    >
                                        {row.errorMessage ??
                                            (
                                                row.status === "DUPLICATE"
                                                    ? "Matching transaction detected"
                                                    : row.status === "IMPORTED"
                                                        ? "Successfully imported"
                                                        : "—"
                                            )}
                                    </p>
                                </TableCell>
                            </TableRow>
                        );
                    })}
                </TableBody>
            </Table>
        </div>
    );
}
