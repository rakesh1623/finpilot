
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

import {
    IntelligentTransactionCell,
} from "./intelligent-transaction-cell";

import {
    readImportIntelligence,
} from "../import-intelligence.utils";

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
            <Table className="w-full min-w-300 table-fixed">
                <TableHeader>
                    <TableRow>
                        <TableHead className="w-16.25">Row</TableHead>
                        <TableHead className="w-31.25">Date</TableHead>
                        <TableHead className="w-[32%]">Transaction</TableHead>
                        <TableHead className="w-35">Category</TableHead>
                        <TableHead className="w-25">Direction / Type</TableHead>

                        <TableHead className="w-31.25 text-right">
                            Amount
                        </TableHead>

                        <TableHead className="w-36.25">Status</TableHead>
                        <TableHead>Details</TableHead>
                    </TableRow>
                </TableHeader>

                <TableBody>
                    {rows.map((row) => {
                        const normalized =
                            row.normalizedData;

                        // const description =
                        //     normalized?.description ??
                        //     getRawValue(
                        //         row.rawData,
                        //         "description"
                        //     );

                        // const merchant =
                        //     normalized?.merchant ??
                        //     getRawValue(
                        //         row.rawData,
                        //         "merchant"
                        //     );

                        const intelligence =
                            readImportIntelligence(row.rawData);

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

                        // const type =
                        //     normalized?.type ??
                        //     getRawValue(
                        //         row.rawData,
                        //         "type"
                        //     );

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

                                <TableCell className="align-top whitespace-normal">

                                    {intelligence.isBankStatement ? (
                                        <IntelligentTransactionCell
                                            rawData={row.rawData}
                                        />
                                    ) : (
                                        <div className="min-w-0 space-y-1">

                                            <p className="whitespace-normal text-sm font-medium wrap-anywhere">
                                                {normalized?.description ||
                                                    getRawValue(
                                                        row.rawData,
                                                        "description"
                                                    )}
                                            </p>

                                            {normalized?.merchant && (
                                                <p className="text-xs text-muted-foreground wrap-anywhere">
                                                    {normalized.merchant}
                                                </p>
                                            )}

                                        </div>
                                    )}

                                </TableCell>

                                <TableCell className="align-top whitespace-normal">

                                    {intelligence.isBankStatement ? (
                                        <div className="space-y-1">

                                            <p className="text-sm wrap-anywhere">
                                                {intelligence.category ||
                                                    intelligence.categoryHint ||
                                                    "Unclassified"}
                                            </p>

                                            <p className="text-xs text-muted-foreground">
                                                {intelligence.category
                                                    ? "Suggested category"
                                                    : intelligence.categoryHint
                                                        ? "Category not assigned"
                                                        : "Review required"}
                                            </p>

                                        </div>
                                    ) : (
                                        categoryName
                                    )}

                                </TableCell>

                                <TableCell className="align-top text-muted-foreground">

                                    {intelligence.isBankStatement
                                        ? normalized?.type === "INCOME"
                                            ? "Credit"
                                            : normalized?.type === "EXPENSE"
                                                ? "Debit"
                                                : "—"
                                        : normalized?.type ||
                                        getRawValue(row.rawData, "type")}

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

                                <TableCell className="align-top">
                                    {intelligence.isBankStatement &&
                                        row.status === "PENDING" ? (
                                        <span className="inline-flex whitespace-nowrap rounded-full border border-amber-500/25 bg-amber-500/10 px-2 py-0.5 text-xs font-medium text-amber-700 dark:text-amber-400">
                                            Review required
                                        </span>
                                    ) : row.status === "EXCLUDED" ? (
                                        <span className="inline-flex whitespace-nowrap rounded-full border bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
                                            Excluded
                                        </span>
                                    ) : (
                                        <ImportStatusBadge status={row.status} />
                                    )}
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
                                                        : row.status === "EXCLUDED"
                                                            ? "Excluded by user during review"
                                                            : "—"
                                            )}
                                    </p>

                                    {row.rawData.sourceDocumentType === "PDF" && (
                                        <p className="text-xs text-muted-foreground">
                                            PDF page{" "}
                                            {getRawValue(
                                                row.rawData,
                                                "sourcePage"
                                            )}

                                            {row.rawData.sourcePage !==
                                                row.rawData.sourceEndPage && (
                                                    <>
                                                        {" – "}
                                                        {getRawValue(
                                                            row.rawData,
                                                            "sourceEndPage"
                                                        )}
                                                    </>
                                                )}
                                        </p>
                                    )}

                                    {row.status === "PENDING" && row.duplicateMatch === "POSSIBLE" && (
                                        <p className="whitespace-normal text-xs text-amber-700 dark:text-amber-400 wrap-anywhere">
                                            Possible duplicate or unverified source identity
                                        </p>
                                    )}
                                </TableCell>
                            </TableRow>
                        );
                    })}
                </TableBody>
            </Table>
        </div>
    );
}
