
"use client";

import { useState } from "react";
import Link from "next/link";

import {
    ScanLine,
    ChevronLeft,
    ChevronRight,
    ArrowUpRight,
    RefreshCw,
    AlertTriangle,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

import {
    Card,
    CardHeader,
    CardTitle,
    CardDescription,
    CardContent,
} from "@/components/ui/card";

import {
    Table,
    TableHeader,
    TableBody,
    TableRow,
    TableHead,
    TableCell,
} from "@/components/ui/table";

import {
    Select,
    SelectTrigger,
    SelectContent,
    SelectValue,
    SelectItem,
} from "@/components/ui/select";

import {
    EmptyState,
} from "@/components/shared/empty-state";

import {
    SectionError,
} from "@/components/shared/section-error";

import {
    useGetReceiptsQuery,
} from "../receiptApi";

import {
    ReceiptStatusBadge,
} from "./receipt-status-badge";

import type {
    ReceiptStatus,
} from "../receipt.types";

import {
    formatCurrency,
    formatDate,
} from "@/lib/formatters";

import {
    getApiErrorMessage,
} from "@/lib/api-error";

type StatusFilter =
    | "ALL"
    | ReceiptStatus;

export function ReceiptHistory() {
    const [page, setPage] = useState(1);

    const [limit, setLimit] = useState(10);

    const [status, setStatus] =
        useState<StatusFilter>("ALL");

    const query = useGetReceiptsQuery(
        {
            page,
            limit,
            status:
                status === "ALL"
                    ? undefined
                    : status,
        },
        {
            refetchOnFocus: true,
            refetchOnReconnect: true,
            refetchOnMountOrArgChange: true,
        }
    );

    const data = query.currentData?.data;

    const receipts = data?.receipts ?? [];

    const pagination = data?.pagination;

    const loading =
        query.isFetching && !data;

    return (
        <Card>
            <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-1">
                        <CardTitle>
                            Receipt history
                        </CardTitle>

                        <CardDescription>
                            Review and manage previously
                            scanned receipts.
                        </CardDescription>
                    </div>

                    <div className="flex flex-wrap gap-2">
                        <Select
                            value={status}
                            onValueChange={(value) => {
                                setStatus(value as StatusFilter);
                                setPage(1);
                            }}
                        >
                            <SelectTrigger
                                className="w-40"
                                aria-label="Filter receipt status"
                            >
                                <SelectValue />
                            </SelectTrigger>

                            <SelectContent>
                                <SelectItem value="ALL">
                                    All receipts
                                </SelectItem>

                                <SelectItem value="REVIEW">
                                    Pending review
                                </SelectItem>

                                <SelectItem value="COMPLETED">
                                    Completed
                                </SelectItem>
                            </SelectContent>
                        </Select>

                        <Button
                            variant="outline"
                            size="icon"
                            aria-label="Refresh receipt history"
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
                </div>
            </CardHeader>

            <CardContent className="space-y-4">
                {query.isError ? (
                    <SectionError
                        title="Unable to load receipts"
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
                ) : receipts.length === 0 ? (
                    <EmptyState
                        icon={ScanLine}
                        title="No receipts found"
                        description="Scan a receipt or change your status filter."
                    />
                ) : (
                    <div className="overflow-x-auto">
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead>Receipt</TableHead>
                                    <TableHead>Merchant</TableHead>
                                    <TableHead>Amount</TableHead>
                                    <TableHead>Status</TableHead>
                                    <TableHead>Scanned</TableHead>

                                    <TableHead className="text-right">
                                        Action
                                    </TableHead>
                                </TableRow>
                            </TableHeader>

                            <TableBody>
                                {receipts.map((receipt) => {
                                    const reviewed =
                                        receipt.reviewedData;

                                    const extracted =
                                        receipt.extractedData;

                                    const amount =
                                        reviewed?.amount ??
                                        extracted?.amount;

                                    const currency =
                                        reviewed?.currency ??
                                        extracted?.currency ??
                                        "INR";

                                    return (
                                        <TableRow key={receipt.id}>
                                            <TableCell>
                                                <div className="flex items-center gap-2">
                                                    <ScanLine className="size-5 shrink-0 text-teal-500" />

                                                    <span className="max-w-48 truncate font-medium">
                                                        {receipt.filename}
                                                    </span>
                                                </div>
                                            </TableCell>

                                            <TableCell>
                                                {reviewed?.merchant ??
                                                    extracted?.merchant ??
                                                    "Unknown"}
                                            </TableCell>

                                            <TableCell className="whitespace-nowrap font-medium">
                                                {amount != null
                                                    ? formatCurrency(
                                                        amount,
                                                        currency
                                                    )
                                                    : "—"}
                                            </TableCell>

                                            <TableCell>
                                                <div className="space-y-1">
                                                    <ReceiptStatusBadge
                                                        status={receipt.status}
                                                    />

                                                    {receipt.status === "REVIEW" &&
                                                        receipt.duplicateDetected && (
                                                            <div className="flex items-center gap-1 text-xs text-amber-500">
                                                                <AlertTriangle className="size-3" />
                                                                Duplicate detected
                                                            </div>
                                                        )}
                                                </div>
                                            </TableCell>

                                            <TableCell className="whitespace-nowrap">
                                                {formatDate(
                                                    receipt.createdAt
                                                )}
                                            </TableCell>

                                            <TableCell className="text-right">
                                                <Button
                                                    variant="ghost"
                                                    size="sm"
                                                    asChild
                                                >
                                                    <Link
                                                        href={`/receipts/${receipt.id}`}
                                                    >
                                                        {receipt.status === "REVIEW"
                                                            ? "Review"
                                                            : "View"}

                                                        <ArrowUpRight className="size-4" />
                                                    </Link>
                                                </Button>
                                            </TableCell>
                                        </TableRow>
                                    );
                                })}
                            </TableBody>
                        </Table>
                    </div>
                )}

                {pagination && (
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <p className="text-sm text-muted-foreground">
                            {pagination.total} receipts ·
                            Page {page} of{" "}
                            {Math.max(
                                1,
                                pagination.totalPages
                            )}
                        </p>

                        <div className="flex flex-wrap gap-2">
                            <Select
                                value={String(limit)}
                                onValueChange={(value) => {
                                    setLimit(Number(value));
                                    setPage(1);
                                }}
                            >
                                <SelectTrigger
                                    className="w-28"
                                    aria-label="Receipts per page"
                                >
                                    <SelectValue />
                                </SelectTrigger>

                                <SelectContent>
                                    {[10, 20, 50].map((size) => (
                                        <SelectItem
                                            key={size}
                                            value={String(size)}
                                        >
                                            {size} rows
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>

                            <Button
                                variant="outline"
                                size="sm"
                                disabled={
                                    page <= 1 ||
                                    query.isFetching
                                }
                                onClick={() =>
                                    setPage((value) => value - 1)
                                }
                            >
                                <ChevronLeft className="size-4" />
                                Previous
                            </Button>

                            <Button
                                variant="outline"
                                size="sm"
                                disabled={
                                    query.isFetching ||
                                    page >= pagination.totalPages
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
