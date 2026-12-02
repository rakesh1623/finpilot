
"use client";

import { AlertTriangle } from "lucide-react";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
    TransactionReviewCentre,
} from "./transaction-review-centre";
import {
    ArrowLeft,
    ArrowRight,
    CheckCircle2,
    ChevronLeft,
    ChevronRight,
    FileSpreadsheet,
    Loader2,
    RefreshCw,
    Info,
    Trash2,
} from "lucide-react";

import { toast } from "sonner";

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
    Alert,
    AlertTitle,
    AlertDescription,
} from "@/components/ui/alert";

import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";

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
    useGetCategoriesQuery,
} from "@/features/categories/categoryApi";

import {
    useGetImportPreviewQuery,
    useConfirmImportMutation,
    useCancelImportMutation,
} from "../importApi";

import {
    ImportSummary,
} from "./import-summary";

import {
    ImportRowsTable,
} from "./import-rows-table";

import {
    ImportStatusBadge,
} from "./import-status-badge";

import type {
    ImportRowStatus,
} from "../import.types";

import {
    getApiErrorMessage,
} from "@/lib/api-error";
import {
    StatementReconciliation,
} from "./statement-reconciliation";
type RowFilter =
    | "ALL"
    | ImportRowStatus;

export function ImportPreview({
    id,
}: {
    id: string;
}) {
    const router = useRouter();

    const [page, setPage] = useState(1);

    const [limit, setLimit] = useState(10);

    const [status, setStatus] =
        useState<RowFilter>("ALL");

    const [confirmOpen, setConfirmOpen] =
        useState(false);

    const [cancelOpen, setCancelOpen] =
        useState(false);

    const [finalizing, setFinalizing] =
        useState(false);

    const query = useGetImportPreviewQuery(
        {
            id,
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

    const categoriesQuery =
        useGetCategoriesQuery({});

    const categories =
        categoriesQuery.data?.data.categories ?? [];

    const categoryNames = new Map(
        categories.map((category) => [
            category.id,
            category.name,
        ])
    );

    const [confirmImport, confirmState] =
        useConfirmImportMutation();

    const [cancelImport, cancelState] =
        useCancelImportMutation();

    const data = query.currentData?.data;

    const batch = data?.batch;

    const summary = data?.summary;

    console.log("Import preview response:", data);
    console.log("Import summary:", summary);

    const pagination = data?.pagination;

    const busy =
        finalizing ||
        confirmState.isLoading ||
        cancelState.isLoading;

    const statementReviewRequired =
        data?.statementReviewRequired;

    const isBankStatement =
        batch?.sourceFormat === "BANK_STATEMENT";

    const canConfirm =
        batch?.status === "REVIEW" &&
        !isBankStatement &&
        Boolean(summary && summary.readyToImport > 0) &&
        statementReviewRequired === false;

    async function handleConfirm() {
        if (!canConfirm || busy) return;

        setFinalizing(true);

        try {
            await confirmImport(id).unwrap();

            setConfirmOpen(false);

            setStatus("ALL");
            setPage(1);

            toast.success(
                "Import confirmed successfully"
            );
        } catch (error) {
            toast.error(
                getApiErrorMessage(error)
            );
        } finally {
            // Reconcile server state, including
            // uncertain network failures.
            try {
                await query.refetch().unwrap();
            } catch {
                // Query error state handles retry.
            }

            setFinalizing(false);
        }
    }

    async function handleCancel() {
        if (
            busy ||
            batch?.status !== "REVIEW"
        ) {
            return;
        }

        try {
            await cancelImport(id).unwrap();

            setCancelOpen(false);

            toast.success("Import cancelled");

            router.replace("/imports");
        } catch (error) {
            toast.error(
                getApiErrorMessage(error)
            );
        }
    }

    if (query.isError && !data) {
        return (
            <div className="space-y-4">
                <Button variant="outline" asChild>
                    <Link href="/imports">
                        <ArrowLeft className="size-4" />
                        Back to imports
                    </Link>
                </Button>

                <SectionError
                    title="Unable to load import"
                    message={getApiErrorMessage(
                        query.error
                    )}
                    onRetry={() =>
                        void query.refetch()
                    }
                />
            </div>
        );
    }

    if (
        !data ||
        !batch ||
        !summary ||
        !pagination
    ) {
        return (
            <div className="space-y-4">
                <Skeleton className="h-12 w-64" />

                <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
                    {Array.from({
                        length: 5,
                    }).map((_, index) => (
                        <Skeleton
                            key={index}
                            className="h-28"
                        />
                    ))}
                </div>

                <Skeleton className="h-96" />
            </div>
        );
    }

    return (
        <div className="min-w-0 space-y-6">
            <Button variant="outline" asChild>
                <Link href="/imports">
                    <ArrowLeft className="size-4" />
                    Back to imports
                </Link>
            </Button>

            <PageHeader
                title={
                    batch.status === "COMPLETED"
                        ? "Import details"
                        : "Review import"
                }
                description="Inspect transaction rows before importing them."
                actions={
                    <Button
                        variant="outline"
                        size="icon"
                        aria-label="Refresh import"
                        disabled={
                            busy || query.isFetching
                        }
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
                }
            />

            <Card>
                <CardContent>
                    <div className="flex flex-wrap items-center gap-3">
                        <FileSpreadsheet className="size-10 shrink-0 text-emerald-500" />

                        <div className="min-w-0 flex-1">
                            <p className="break-all font-semibold">
                                {batch.filename}
                            </p>

                            <p className="text-sm text-muted-foreground">
                                {batch.totalRows} transaction rows
                            </p>
                        </div>

                        <ImportStatusBadge
                            status={batch.status}
                        />
                    </div>
                </CardContent>
            </Card>

            {query.isError && (
                <SectionError
                    title="Unable to refresh import"
                    message={getApiErrorMessage(
                        query.error
                    )}
                    onRetry={() =>
                        void query.refetch()
                    }
                />
            )}

            <ImportSummary
                batch={batch}
                summary={summary}
            />

            {batch.reconciliation && (
                <StatementReconciliation
                    batch={batch}
                />
            )}

            {batch.status === "REVIEW" && !isBankStatement && (
                <Alert>
                    <Info className="size-4" />

                    <AlertTitle>
                        Review before confirming
                    </AlertTitle>

                    <AlertDescription>
                        {summary.readyToImport} rows are
                        eligible for import.
                        Duplicate and rejected rows
                        will be skipped.

                        Final counts may change if
                        matching transactions are
                        created before confirmation.
                    </AlertDescription>
                </Alert>
            )}

            {batch.status === "REVIEW" &&
                !isBankStatement &&
                summary.readyToImport === 0 && (
                    <Alert>
                        <Info className="size-4" />

                        <AlertTitle>
                            No eligible transactions
                        </AlertTitle>

                        <AlertDescription>
                            This file contains no rows
                            ready to import. Review the
                            errors, cancel this batch,
                            and upload a corrected file.
                        </AlertDescription>
                    </Alert>
                )}

            {batch.status === "COMPLETED" && (
                <Alert className="border-emerald-500/30 bg-emerald-500/5">
                    <CheckCircle2 className="size-4 text-emerald-500" />

                    <AlertTitle>
                        Import completed
                    </AlertTitle>

                    <AlertDescription>
                        {batch.importedRows} transactions
                        were imported successfully.

                        Your transaction list, budgets
                        and financial analytics have
                        been invalidated for refresh.
                    </AlertDescription>
                </Alert>
            )}

            {batch.status === "PROCESSING" && (
                <Alert>
                    <Loader2 className="size-4 animate-spin" />

                    <AlertTitle>
                        Import processing
                    </AlertTitle>

                    <AlertDescription>
                        This batch is still being
                        processed. Refresh to check
                        its current status.
                    </AlertDescription>
                </Alert>
            )}

            {batch.status === "FAILED" && (
                <Alert variant="destructive">
                    <AlertTitle>
                        Import failed
                    </AlertTitle>

                    <AlertDescription>
                        This batch could not be
                        processed. Return to imports
                        and upload a corrected file.
                    </AlertDescription>
                </Alert>
            )}

            {batch.status === "REVIEW" &&
                (isBankStatement || statementReviewRequired) && (
                    <Alert className="border-amber-500/30 bg-amber-500/5">

                        <AlertTriangle className="size-4 text-amber-500" />

                        <AlertTitle>
                            Bank statement detected
                        </AlertTitle>

                        <AlertDescription>
                            Your statement has been parsed successfully.

                            Review the transactions using the
                            Transaction Review Centre below.

                            You can edit merchants, categories,
                            transaction natures and payment methods,
                            approve transactions or exclude them.

                            Your review progress is automatically saved.
                            Financial records will not be updated
                            until the import is confirmed.
                        </AlertDescription>

                    </Alert>
                )}

            {isBankStatement ? (
                categoriesQuery.isError ? (
                    <SectionError
                        title="Unable to load categories"
                        message={getApiErrorMessage(
                            categoriesQuery.error
                        )}
                        onRetry={() =>
                            void categoriesQuery.refetch()
                        }
                    />
                ) : categoriesQuery.isLoading ? (
                    <Skeleton className="h-96" />
                ) : (
                    <TransactionReviewCentre
                        key={batch.id}
                        batchId={batch.id}
                        categories={categories}
                    />
                )
            ) : (

                <Card>
                    <CardHeader>
                        <div className="flex flex-wrap items-center justify-between gap-3">
                            <div className="space-y-1">
                                <CardTitle>
                                    Transaction preview
                                </CardTitle>

                                <CardDescription>
                                    Inspect valid, duplicate
                                    and rejected rows.
                                </CardDescription>
                            </div>

                            <div className="flex flex-wrap gap-2">
                                <Select
                                    value={status}
                                    disabled={busy}
                                    onValueChange={(value) => {
                                        setStatus(value as RowFilter);
                                        setPage(1);
                                    }}
                                >
                                    <SelectTrigger
                                        aria-label="Filter import rows"
                                        className="w-40"
                                    >
                                        <SelectValue />
                                    </SelectTrigger>

                                    <SelectContent>
                                        <SelectItem value="ALL">
                                            All rows
                                        </SelectItem>

                                        <SelectItem value="PENDING">
                                            Ready
                                        </SelectItem>

                                        <SelectItem value="DUPLICATE">
                                            Duplicates
                                        </SelectItem>

                                        <SelectItem value="REJECTED">
                                            Rejected
                                        </SelectItem>

                                        <SelectItem value="IMPORTED">
                                            Imported
                                        </SelectItem>
                                    </SelectContent>
                                </Select>

                                <Select
                                    value={String(limit)}
                                    disabled={busy}
                                    onValueChange={(value) => {
                                        setLimit(Number(value));
                                        setPage(1);
                                    }}
                                >
                                    <SelectTrigger
                                        aria-label="Rows per page"
                                        className="w-28"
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
                            </div>
                        </div>
                    </CardHeader>

                    <CardContent className="space-y-4">
                        <ImportRowsTable
                            rows={data.rows}
                            categoryNames={categoryNames}
                        />

                        <div className="flex flex-wrap items-center justify-between gap-3">
                            <p className="text-sm text-muted-foreground">
                                {pagination.total} matching rows
                                · Page {page} of{" "}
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
                                        busy ||
                                        query.isFetching ||
                                        page <= 1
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
                                        busy ||
                                        query.isFetching ||
                                        page >=
                                        pagination.totalPages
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
                    </CardContent>
                </Card>
            )}

            {batch.status === "REVIEW" && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4">

                    <div>
                        <p className="font-medium">
                            {isBankStatement
                                ? "Manage statement import"
                                : "Ready to finalize?"}
                        </p>

                        <p className="text-sm text-muted-foreground">
                            {isBankStatement
                                ? "Your review progress is saved automatically."
                                : "Only eligible rows will become transactions."}
                        </p>
                    </div>

                    <div className="flex flex-wrap gap-2">

                        <Button
                            variant="outline"
                            disabled={
                                busy ||
                                query.isFetching ||
                                query.isError
                            }
                            onClick={() =>
                                setCancelOpen(true)
                            }
                        >
                            <Trash2 className="size-4" />
                            Cancel import
                        </Button>

                        {!isBankStatement && (
                            <Button
                                disabled={
                                    !canConfirm ||
                                    busy ||
                                    query.isFetching ||
                                    query.isError
                                }
                                onClick={() =>
                                    setConfirmOpen(true)
                                }
                            >
                                {busy && (
                                    <Loader2 className="size-4 animate-spin" />
                                )}

                                Import {summary.readyToImport} transactions
                            </Button>
                        )}

                    </div>

                </div>
            )}

            {batch.status === "COMPLETED" && (
                <div className="flex flex-wrap justify-end gap-2">
                    <Button variant="outline" asChild>
                        <Link href="/imports">
                            Import another file
                        </Link>
                    </Button>

                    <Button asChild>
                        <Link href="/transactions">
                            View transactions
                            <ArrowRight className="size-4" />
                        </Link>
                    </Button>
                </div>
            )}

            {!isBankStatement && (
                <ConfirmationDialog
                    open={confirmOpen}
                    onOpenChange={(open) => {
                        if (!busy) {
                            setConfirmOpen(open);
                        }
                    }}
                    title="Confirm transaction import?"
                    description={`Up to ${summary.readyToImport} transactions will be added to your account. ${summary.duplicates} duplicate and ${summary.rejected} rejected rows will be skipped. This action cannot be undone as a single batch.`}
                    confirmLabel="Confirm import"
                    isLoading={busy}
                    onConfirm={handleConfirm}
                />
            )}

            <ConfirmationDialog
                open={cancelOpen}
                onOpenChange={(open) => {
                    if (!busy) {
                        setCancelOpen(open);
                    }
                }}
                title="Cancel import?"
                description="This import batch and its staged rows will be deleted. Existing financial transactions will not be affected."
                confirmLabel="Cancel import"
                isLoading={cancelState.isLoading}
                onConfirm={handleCancel}
            />
        </div>
    );
}
