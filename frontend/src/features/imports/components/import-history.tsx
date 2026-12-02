
"use client";

import { useState } from "react";
import Link from "next/link";

import {
    FileSpreadsheet,
    ChevronLeft,
    ChevronRight,
    RefreshCw,
    ArrowUpRight,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

import {
    Card,
    CardContent,
    CardHeader,
    CardTitle,
    CardDescription,
} from "@/components/ui/card";

import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from "@/components/ui/table";

import {
    EmptyState,
} from "@/components/shared/empty-state";

import {
    SectionError,
} from "@/components/shared/section-error";

import {
    useGetImportsQuery,
} from "../importApi";

import {
    ImportStatusBadge,
} from "./import-status-badge";

import {
    formatDate,
} from "@/lib/formatters";

import {
    getApiErrorMessage,
} from "@/lib/api-error";

const PAGE_SIZE = 10;

export function ImportHistory() {
    const [page, setPage] = useState(1);

    const query = useGetImportsQuery(
        {
            page,
            limit: PAGE_SIZE,
        },
        {
            refetchOnFocus: true,
            refetchOnReconnect: true,
            refetchOnMountOrArgChange: true,
        }
    );

    const data = query.currentData?.data;

    const imports = data?.imports ?? [];

    const pagination = data?.pagination;

    const loading =
        query.isFetching && !data;

    return (
        <Card>
            <CardHeader>
                <div className="flex items-center justify-between gap-3">
                    <div className="space-y-1">
                        <CardTitle>
                            Import history
                        </CardTitle>

                        <CardDescription>
                            Track review progress and manage your
                            completed transaction imports.
                        </CardDescription>
                    </div>

                    <Button
                        variant="outline"
                        size="icon"
                        aria-label="Refresh import history"
                        disabled={query.isFetching}
                        onClick={() =>
                            void query.refetch()
                        }
                    >
                        <RefreshCw
                            className={
                                query.isFetching
                                    ? "size-4 animate-spin"
                                    : "size-4"
                            }
                        />
                    </Button>
                </div>
            </CardHeader>

            <CardContent className="space-y-4">
                {query.isError ? (
                    <SectionError
                        title="Unable to load imports"
                        message={getApiErrorMessage(
                            query.error
                        )}
                        onRetry={() =>
                            void query.refetch()
                        }
                    />
                ) : loading ? (
                    <div className="space-y-3">
                        {Array.from({
                            length: 5,
                        }).map((_, index) => (
                            <Skeleton
                                key={index}
                                className="h-14 w-full"
                            />
                        ))}
                    </div>
                ) : imports.length === 0 ? (
                    <EmptyState
                        icon={FileSpreadsheet}
                        title="No imports found"
                        description="Upload a CSV, Excel or supported PDF statement to get started."
                    />
                ) : (
                    <div className="overflow-x-auto">
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead>
                                        File
                                    </TableHead>

                                    <TableHead>
                                        Status
                                    </TableHead>

                                    <TableHead>Total rows</TableHead>

                                    <TableHead>Approved</TableHead>

                                    <TableHead>Pending</TableHead>

                                    <TableHead>Imported</TableHead>

                                    <TableHead>Excluded</TableHead>
                                    <TableHead>Duplicates</TableHead>
                                    <TableHead>Rejected</TableHead>

                                    <TableHead>Created</TableHead>
                                    <TableHead>Completed</TableHead>

                                    <TableHead className="text-right">
                                        Action
                                    </TableHead>
                                </TableRow>
                            </TableHeader>

                            <TableBody>
                                {imports.map((batch) => (
                                    <TableRow key={batch.id}>
                                        <TableCell>
                                            <div className="flex items-center gap-2">
                                                <FileSpreadsheet className="size-5 shrink-0 text-emerald-500" />

                                                <span className="max-w-52 truncate font-medium">
                                                    {batch.filename}
                                                </span>
                                            </div>
                                        </TableCell>

                                        <TableCell>
                                            <div className="space-y-2">
                                                <ImportStatusBadge
                                                    status={batch.status}
                                                />

                                                {batch.status === "REVIEW" &&
                                                    batch.sourceFormat === "BANK_STATEMENT" &&
                                                    batch.historySummary &&
                                                    batch.historySummary.progressPercentage !== null && (
                                                        <div className="min-w-28 space-y-1">
                                                            <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                                                                <div
                                                                    className="h-full rounded-full bg-emerald-500 transition-all"
                                                                    style={{
                                                                        width: `${batch.historySummary
                                                                            .progressPercentage
                                                                            }%`,
                                                                    }}
                                                                />
                                                            </div>

                                                            <p className="text-xs text-muted-foreground">
                                                                {
                                                                    batch.historySummary
                                                                        .progressPercentage
                                                                }% reviewed
                                                            </p>
                                                        </div>
                                                    )}
                                            </div>
                                        </TableCell>

                                        <TableCell>
                                            {batch.totalRows}
                                        </TableCell>

                                        <TableCell className="font-medium text-emerald-600">
                                            {batch.sourceFormat === "BANK_STATEMENT"
                                                ? batch.historySummary?.approved ?? "—"
                                                : "—"}
                                        </TableCell>

                                        <TableCell className="font-medium text-amber-600">
                                            {batch.historySummary?.pending ?? "—"}
                                        </TableCell>

                                        <TableCell className="font-medium">
                                            {batch.historySummary?.imported ??
                                                batch.importedRows}
                                        </TableCell>

                                        <TableCell>
                                            {batch.historySummary?.excluded ?? "—"}
                                        </TableCell>

                                        <TableCell>
                                            {batch.historySummary?.duplicates ?? "—"}
                                        </TableCell>

                                        <TableCell>
                                            {batch.historySummary?.rejected ?? "—"}
                                        </TableCell>

                                        <TableCell className="whitespace-nowrap">
                                            {formatDate(batch.createdAt)}
                                        </TableCell>

                                        <TableCell className="whitespace-nowrap">
                                            {batch.completedAt
                                                ? formatDate(batch.completedAt)
                                                : "—"}
                                        </TableCell>

                                        <TableCell className="text-right">
                                            <Button
                                                variant="ghost"
                                                size="sm"
                                                asChild
                                            >
                                                <Link
                                                    href={`/imports/${batch.id}`}
                                                >
                                                    {batch.status === "REVIEW"
                                                        ? "Review"
                                                        : "View"}

                                                    <ArrowUpRight className="size-4" />
                                                </Link>
                                            </Button>
                                        </TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    </div>
                )}

                {pagination && (
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <p className="text-sm text-muted-foreground">
                            {pagination.total} imports ·
                            Page {page} of{" "}
                            {Math.max(
                                1,
                                pagination.totalPages
                            )}
                        </p>

                        <div className="flex gap-2">
                            <Button
                                variant="outline"
                                size="sm"
                                disabled={
                                    page <= 1 ||
                                    query.isFetching
                                }
                                onClick={() =>
                                    setPage((value) =>
                                        Math.max(1, value - 1)
                                    )
                                }
                            >
                                <ChevronLeft className="size-4" />
                                Previous
                            </Button>

                            <Button
                                variant="outline"
                                size="sm"
                                disabled={
                                    page >=
                                    pagination.totalPages ||
                                    query.isFetching
                                }
                                onClick={() =>
                                    setPage((value) => value + 1)
                                }
                            >
                                Next
                                <ChevronRight className="size-4" />
                            </Button>
                        </div>
                    </div>
                )}
            </CardContent>
        </Card>
    );
}
