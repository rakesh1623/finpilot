
"use client";

import { useRef, useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ConfirmationDialog } from "@/components/shared/confirmation-dialog";

import {
    useGetTransactionReviewsQuery,
    useUpdateTransactionReviewMutation,
    useBulkReviewTransactionsMutation,
} from "../importApi";

import type {
    TransactionReviewRow,
    ImportBatchStatus,
    TransactionNature,
    ReviewPaymentMethod,
    ReviewEffectiveData,
    ReviewFilters,
    UpdateReviewRequest,
} from "../import.types";

type CategoryOption = {
    id: string;
    name: string;
    type: "INCOME" | "EXPENSE";
};

type Props = {
    batchId: string;
    categories: CategoryOption[];
    batchStatus: ImportBatchStatus;
    parentBusy: boolean;
    onConfirmStatement: () => Promise<void>;
};

const NATURES: TransactionNature[] = [
    "REGULAR",
    "TRANSFER",
    "INVESTMENT",
    "REFUND",
    "DEBT_REPAYMENT",
    "LOAN_PROCEEDS",
    "CASH_WITHDRAWAL",
    "UNKNOWN",
];

const PAYMENT_METHODS: ReviewPaymentMethod[] = [
    "UPI",
    "NEFT",
    "IMPS",
    "RTGS",
    "ACH",
    "CARD",
    "ATM",
    "CHEQUE",
    "CASH",
    "BANK_TRANSFER",
    "OTHER",
    "UNKNOWN",
];

const selectClass =
    "h-9 rounded-md border bg-background px-3 text-sm";

function readable(value: string) {
    return value.replaceAll("_", " ");
}

function errorMessage(error: unknown) {
    if (
        error &&
        typeof error === "object" &&
        "data" in error
    ) {
        const data = error.data;

        if (
            data &&
            typeof data === "object" &&
            "message" in data &&
            typeof data.message === "string"
        ) {
            return data.message;
        }
    }

    return "Unable to update transaction review";
}

function formatAmount(row: TransactionReviewRow) {
    if (row.amount === null) return "—";

    return new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: row.currency || "INR",
    }).format(Number(row.amount));
}

export function TransactionReviewCentre({
    batchId,
    categories,
    batchStatus,
    parentBusy,
    onConfirmStatement,
}: Props) {
    const [page, setPage] = useState(1);

    const [status, setStatus] =
        useState<ReviewFilters["reviewStatus"]>();

    const [nature, setNature] =
        useState<TransactionNature>();

    const [duplicate, setDuplicate] =
        useState<ReviewFilters["duplicateMatch"]>();

    const [search, setSearch] = useState("");

    const [selected, setSelected] =
        useState<string[]>([]);

    const [editing, setEditing] = useState<{
        row: TransactionReviewRow;
        changes: ReviewEffectiveData;
        keepDuplicate: boolean;
    } | null>(null);

    const [confirmOpen, setConfirmOpen] = useState(false);
    const [confirming, setConfirming] = useState(false);
    const confirmingRef = useRef(false);

    const query = useGetTransactionReviewsQuery({
        batchId,
        page,
        limit: 20,
        reviewStatus: status,
        nature,
        duplicateMatch: duplicate,
        search: search || undefined,
    }, {
        refetchOnFocus: true,
        refetchOnReconnect: true,
        refetchOnMountOrArgChange: true,
    });

    const [updateReview, updateState] =
        useUpdateTransactionReviewMutation();

    const [bulkReview, bulkState] =
        useBulkReviewTransactionsMutation();

    const data = query.currentData?.data;

    const rows = data?.rows ?? [];
    const summary = data?.summary;
    const confirmationPolicy = summary?.confirmationPolicy;
    const confirmationBlocked = confirmationPolicy?.allowed !== true;

    const busy =
        parentBusy ||
        confirming ||
        updateState.isLoading ||
        bulkState.isLoading ||
        query.isFetching;

    const editable =
        batchStatus === "REVIEW" &&
        data?.batch.status === "REVIEW";

    const completed =
        batchStatus === "COMPLETED" ||
        data?.batch.status === "COMPLETED";

    const canConfirm =
        editable &&
        !busy &&
        !query.isError &&
        editing === null &&
        !confirmationBlocked &&
        summary?.readyForConfirmation === true;

    async function handleConfirmStatement() {
        if (confirmingRef.current || busy) return;
        if (!canConfirm) {
            setConfirmOpen(false);
            toast.error("Review data changed. Check the latest review status before confirming.");
            return;
        }

        confirmingRef.current = true;
        setConfirming(true);

        try {
            await onConfirmStatement();
        } finally {
            // Require a fresh review snapshot after any confirmation attempt.
            setConfirmOpen(false);
            setSelected([]);
            try {
                await query.refetch().unwrap();
            } catch {
                // The review query error state offers a retry.
            }
            confirmingRef.current = false;
            setConfirming(false);
        }
    }

    const selectableRows = rows.filter(
        row =>
            row.status === "PENDING" &&
            row.duplicateMatch !== "EXACT"
    );

    function resetSelection() {
        setPage(1);
        setSelected([]);
        setEditing(null);
    }

    function toggleRow(id: string) {
        setSelected(previous =>
            previous.includes(id)
                ? previous.filter(item => item !== id)
                : [...previous, id]
        );
    }

    async function performAction(
        row: TransactionReviewRow,
        action: UpdateReviewRequest["action"],
        changes?: ReviewEffectiveData,
        keepDuplicate = false
    ) {
        if (!editable || busy || confirmOpen || confirmingRef.current) return;

        try {
            await updateReview({
                batchId,
                rowId: row.id,
                action,
                expectedVersion: row.reviewVersion,
                changes,

                ...(keepDuplicate && {
                    duplicateResolution: "KEEP" as const,
                }),
            }).unwrap();

            toast.success("Transaction review updated");

            setEditing(null);
            setSelected(previous =>
                previous.filter(id => id !== row.id)
            );
        } catch (error) {
            toast.error(errorMessage(error));
        }
    }

    function isReadyToApprove(row: TransactionReviewRow) {
        const {
            nature,
            categoryId,
            description,
        } = row.effectiveData;

        if (
            row.status !== "PENDING" ||
            row.reviewStatus !== "PENDING" ||
            row.duplicateMatch === "EXACT" ||
            nature === "UNKNOWN" ||
            !description.trim()
        ) {
            return false;
        }

        if (
            row.duplicateMatch === "POSSIBLE" &&
            row.duplicateResolution !== "KEEP"
        ) {
            return false;
        }

        if (nature === "REGULAR" && !categoryId) {
            return false;
        }

        if (
            nature === "LOAN_PROCEEDS" &&
            row.type !== "INCOME"
        ) {
            return false;
        }

        if (
            ["DEBT_REPAYMENT", "CASH_WITHDRAWAL"].includes(nature) &&
            row.type !== "EXPENSE"
        ) {
            return false;
        }

        if (
            categoryId &&
            !categories.some(
                category =>
                    category.id === categoryId &&
                    category.type === row.type
            )
        ) {
            return false;
        }

        return true;
    }

    const readyRowsOnPage =
        selectableRows.filter(isReadyToApprove);

    const readySelectedRows =
        readyRowsOnPage.filter(row =>
            selected.includes(row.id)
        );

    const readyCount =
        selected.length > 0
            ? readySelectedRows.length
            : readyRowsOnPage.length;

    async function performBulk(
        action: "APPROVE" | "EXCLUDE" | "RESET"
    ) {
        if (
            !editable ||
            busy ||
            confirmOpen ||
            confirmingRef.current ||
            query.isError ||
            editing !== null
        ) {
            return;
        }

        const selectedRows =
            action === "APPROVE" && selected.length === 0
                ? readyRowsOnPage
                : selectableRows.filter(
                    row => selected.includes(row.id)
                );

        if (!selectedRows.length) return;

        // For approval, process only eligible transactions.
        const eligibleRows =
            action === "APPROVE"
                ? selectedRows.filter(isReadyToApprove)
                : selectedRows;

        const skippedCount =
            selectedRows.length - eligibleRows.length;

        if (!eligibleRows.length) {
            toast.info(
                "No selected transactions are ready for approval"
            );
            return;
        }

        try {
            const result = await bulkReview({
                batchId,
                action,

                rows: eligibleRows.map(row => ({
                    rowId: row.id,
                    expectedVersion: row.reviewVersion,
                })),
            }).unwrap();

            if (action === "APPROVE") {
                toast.success(
                    `${result.data.updatedCount} transactions approved. ` +
                    `${skippedCount} skipped.`
                );
            } else {
                toast.success(
                    `${result.data.updatedCount} transactions updated`
                );
            }

            setSelected([]);

        } catch (error) {
            toast.error(errorMessage(error));
        }
    }

    if (query.isError) {
        return (
            <Card className="p-6">
                <p>Unable to load transaction reviews.</p>

                <Button
                    variant="outline"
                    onClick={() => query.refetch()}
                >
                    Retry
                </Button>
            </Card>
        );
    }

    if (!data || !summary) {
        return (
            <Card className="p-6">
                Loading transaction reviews...
            </Card>
        );
    }

    return (
        <div className="space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                    <h2 className="text-xl font-semibold">
                        {completed ? "Reviewed statement transactions" : "Transaction Review Centre"}
                    </h2>

                    <p className="text-sm text-muted-foreground">
                        {completed
                            ? "This import is complete. The reviewed rows are read-only."
                            : "Verify transaction classifications before importing."}
                    </p>
                </div>

                <Button
                    variant="outline"
                    size="sm"
                    disabled={busy || confirmOpen}
                    onClick={() => void query.refetch()}
                >
                    <RefreshCw className={query.isFetching ? "size-4 animate-spin" : "size-4"} />
                    Refresh reviews
                </Button>
            </div>

            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                {[
                    ["Total rows", summary.totalRows],
                    ["Pending", summary.pending],
                    [completed ? "Imported" : "Approved", completed ? summary.imported : summary.approved],
                    ["Excluded", summary.excluded],
                ].map(([label, value]) => (
                    <Card
                        key={label}
                        className="space-y-1 p-4"
                    >
                        <p className="text-sm text-muted-foreground">
                            {label}
                        </p>

                        <p className="text-2xl font-semibold">
                            {value}
                        </p>
                    </Card>
                ))}
            </div>

            <Card className="space-y-3 p-4">
                <div className="flex justify-between text-sm">
                    <span>Review progress</span>

                    <span>
                        {summary.progressPercentage}%
                    </span>
                </div>

                <progress
                    className="h-2 w-full accent-emerald-600"
                    value={summary.progressPercentage}
                    max={100}
                />

                <p className="text-sm text-muted-foreground">
                    {summary.reviewedRows} of{" "}
                    {summary.reviewableRows} reviewed
                </p>

                <p className="text-sm text-muted-foreground">
                    {summary.exactDuplicates} exact duplicates ·{" "}
                    {summary.rejected} rejected ·{" "}
                    {summary.unresolvedDuplicates} unresolved
                    possible duplicates
                </p>
            </Card>

            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                <Input
                    placeholder="Search merchant or narration"
                    disabled={confirming || confirmOpen || parentBusy}
                    value={search}
                    onChange={event => {
                        setSearch(event.target.value);
                        resetSelection();
                    }}
                />

                <select
                    aria-label="Review status"
                    disabled={confirming || confirmOpen || parentBusy}
                    className={selectClass}
                    value={status ?? ""}
                    onChange={event => {
                        setStatus(
                            event.target.value === "PENDING"
                                ? "PENDING"
                                : event.target.value === "APPROVED"
                                    ? "APPROVED"
                                    : event.target.value === "EXCLUDED"
                                        ? "EXCLUDED"
                                        : undefined
                        );

                        resetSelection();
                    }}
                >
                    <option value="">All review statuses</option>
                    <option value="PENDING">Pending</option>
                    <option value="APPROVED">Approved</option>
                    <option value="EXCLUDED">Excluded</option>
                </select>

                <select
                    aria-label="Transaction nature"
                    disabled={confirming || confirmOpen || parentBusy}
                    className={selectClass}
                    value={nature ?? ""}
                    onChange={event => {
                        setNature(
                            NATURES.find(
                                item => item === event.target.value
                            )
                        );

                        resetSelection();
                    }}
                >
                    <option value="">All natures</option>

                    {NATURES.map(item => (
                        <option key={item} value={item}>
                            {readable(item)}
                        </option>
                    ))}
                </select>

                <select
                    aria-label="Duplicate status"
                    disabled={confirming || confirmOpen || parentBusy}
                    className={selectClass}
                    value={duplicate ?? ""}
                    onChange={event => {
                        setDuplicate(
                            event.target.value === "NONE"
                                ? "NONE"
                                : event.target.value === "POSSIBLE"
                                    ? "POSSIBLE"
                                    : event.target.value === "EXACT"
                                        ? "EXACT"
                                        : undefined
                        );

                        resetSelection();
                    }}
                >
                    <option value="">All duplicate statuses</option>
                    <option value="NONE">No duplicate</option>
                    <option value="POSSIBLE">Possible duplicate</option>
                    <option value="EXACT">Exact duplicate</option>
                </select>
            </div>

            {editable && (
                <div className="flex flex-wrap items-center gap-2">
                    <label className="flex items-center gap-2 text-sm">
                        <input
                            type="checkbox"
                            disabled={busy || !editable}
                            checked={
                                selectableRows.length > 0 &&
                                selectableRows.every(row =>
                                    selected.includes(row.id)
                                )
                            }
                            onChange={event =>
                                setSelected(
                                    event.target.checked
                                        ? selectableRows.map(row => row.id)
                                        : []
                                )
                            }
                        />

                        Select page
                    </label>

                    <span className="text-sm text-muted-foreground">
                        {selected.length} selected
                    </span>

                    <Button
                        size="sm"
                        disabled={
                            busy ||
                            !editable ||
                            query.isError ||
                            query.isFetching ||
                            editing !== null ||
                            confirmOpen ||
                            readyCount === 0
                        }
                        onClick={() => performBulk("APPROVE")}
                    >
                        {selected.length > 0
                            ? `Approve selected ready (${readyCount})`
                            : `Approve page ready (${readyCount})`}
                    </Button>

                    <Button
                        size="sm"
                        variant="outline"
                        disabled={
                            busy || !editable || !selected.length
                        }
                        onClick={() => performBulk("EXCLUDE")}
                    >
                        Exclude selected
                    </Button>

                    <Button
                        size="sm"
                        variant="outline"
                        disabled={
                            busy || !editable || !selected.length
                        }
                        onClick={() => performBulk("RESET")}
                    >
                        Reset selected
                    </Button>
                </div>
            )}

            {rows.length === 0 && (
                <Card className="p-8 text-center">
                    No transactions match these filters.
                </Card>
            )}

            {rows.map(row => {
                const rowEditable =
                    editable &&
                    row.status === "PENDING" &&
                    row.duplicateMatch !== "EXACT";

                const isEditing =
                    rowEditable && editing?.row.id === row.id;

                const category = categories.find(
                    item =>
                        item.id === row.effectiveData.categoryId
                );

                return (
                    <Card
                        key={row.id}
                        className="space-y-3 p-4"
                    >
                        <div className="flex items-start gap-3">
                            {editable && (
                                <input
                                    type="checkbox"
                                    aria-label={`Select row ${row.rowNumber}`}
                                    disabled={busy || !rowEditable}
                                    checked={selected.includes(row.id)}
                                    onChange={() => toggleRow(row.id)}
                                />
                            )}

                            <div className="min-w-0 flex-1">
                                <p className="font-medium">
                                    {row.effectiveData.merchant ||
                                        row.effectiveData.description ||
                                        "Unknown merchant"}
                                </p>

                                <p className="text-xs text-muted-foreground">
                                    Row {row.rowNumber} ·{" "}
                                    {row.date ?? "Unknown date"}
                                </p>

                                <p className="mt-1 wrap-break-word text-sm text-muted-foreground">
                                    {row.originalNarration}
                                </p>

                                <p className="mt-2 text-sm">
                                    {category?.name ?? "Uncategorized"}
                                    {" · "}
                                    {readable(row.effectiveData.nature)}
                                    {" · "}
                                    {row.effectiveData.paymentMethod}
                                </p>
                            </div>

                            <div className="text-right">
                                <p className="font-semibold">
                                    {row.type === "INCOME"
                                        ? "+"
                                        : row.type === "EXPENSE"
                                            ? "−"
                                            : ""}
                                    {formatAmount(row)}
                                </p>

                                <p className="text-xs text-muted-foreground">
                                    {row.status === "PENDING"
                                        ? row.reviewStatus
                                        : row.status}
                                </p>
                            </div>
                        </div>

                        {row.duplicateMatch === "POSSIBLE" && (
                            <p className="text-sm text-amber-600">
                                Possible duplicate ·{" "}
                                {readable(row.duplicateResolution)}
                            </p>
                        )}

                        {row.errorMessage && (
                            <p className="text-xs text-muted-foreground">
                                {row.errorMessage}
                            </p>
                        )}

                        {isEditing && editing ? (
                            <fieldset disabled={busy || confirmOpen} className="space-y-3 border-t pt-3">
                                <label className="block text-sm">
                                    Merchant

                                    <Input
                                        value={editing.changes.merchant ?? ""}
                                        onChange={event =>
                                            setEditing({
                                                ...editing,
                                                changes: {
                                                    ...editing.changes,
                                                    merchant:
                                                        event.target.value || null,
                                                },
                                            })
                                        }
                                    />
                                </label>

                                <label className="block text-sm">
                                    Description

                                    <Input
                                        value={editing.changes.description}
                                        onChange={event =>
                                            setEditing({
                                                ...editing,
                                                changes: {
                                                    ...editing.changes,
                                                    description:
                                                        event.target.value,
                                                },
                                            })
                                        }
                                    />
                                </label>

                                <label className="block space-y-1 text-sm">
                                    <span>Category</span>

                                    <select
                                        className={`${selectClass} w-full`}
                                        value={editing.changes.categoryId ?? ""}
                                        onChange={event =>
                                            setEditing({
                                                ...editing,
                                                changes: {
                                                    ...editing.changes,
                                                    categoryId:
                                                        event.target.value || null,
                                                },
                                            })
                                        }
                                    >
                                        <option value="">
                                            Uncategorized
                                        </option>

                                        {categories
                                            .filter(category =>
                                                category.type === row.type
                                            )
                                            .map(category => (
                                                <option
                                                    key={category.id}
                                                    value={category.id}
                                                >
                                                    {category.name}
                                                </option>
                                            ))}
                                    </select>
                                </label>

                                <label className="block space-y-1 text-sm">
                                    <span>Transaction nature</span>

                                    <select
                                        className={`${selectClass} w-full`}
                                        value={editing.changes.nature}
                                        onChange={event =>
                                            setEditing({
                                                ...editing,
                                                changes: {
                                                    ...editing.changes,
                                                    nature:
                                                        NATURES.find(
                                                            item =>
                                                                item === event.target.value
                                                        ) ?? "UNKNOWN",
                                                },
                                            })
                                        }
                                    >
                                        {NATURES.map(item => (
                                            <option key={item} value={item}>
                                                {readable(item)}
                                            </option>
                                        ))}
                                    </select>
                                </label>

                                <label className="block space-y-1 text-sm">
                                    <span>Payment method</span>

                                    <select
                                        className={`${selectClass} w-full`}
                                        value={editing.changes.paymentMethod}
                                        onChange={event =>
                                            setEditing({
                                                ...editing,
                                                changes: {
                                                    ...editing.changes,
                                                    paymentMethod:
                                                        PAYMENT_METHODS.find(
                                                            item =>
                                                                item === event.target.value
                                                        ) ?? "UNKNOWN",
                                                },
                                            })
                                        }
                                    >
                                        {PAYMENT_METHODS.map(item => (
                                            <option key={item} value={item}>
                                                {item}
                                            </option>
                                        ))}
                                    </select>
                                </label>

                                {row.duplicateMatch === "POSSIBLE" && (
                                    <label className="flex items-center gap-2 text-sm">
                                        <input
                                            type="checkbox"
                                            checked={editing.keepDuplicate}
                                            onChange={event =>
                                                setEditing({
                                                    ...editing,
                                                    keepDuplicate:
                                                        event.target.checked,
                                                })
                                            }
                                        />

                                        I verified this is a separate
                                        transaction.
                                    </label>
                                )}

                                <div className="flex flex-wrap gap-2">
                                    <Button
                                        variant="outline"
                                        onClick={() => setEditing(null)}
                                    >
                                        Cancel
                                    </Button>

                                    <Button
                                        variant="outline"
                                        disabled={busy}
                                        onClick={() =>
                                            performAction(
                                                editing.row,
                                                "SAVE",
                                                editing.changes,
                                                editing.keepDuplicate
                                            )
                                        }
                                    >
                                        Save changes
                                    </Button>

                                    <Button
                                        disabled={busy}
                                        onClick={() =>
                                            performAction(
                                                editing.row,
                                                "APPROVE",
                                                editing.changes,
                                                editing.keepDuplicate
                                            )
                                        }
                                    >
                                        Save and approve
                                    </Button>
                                </div>
                            </fieldset>
                        ) : rowEditable && (
                            <div className="flex flex-wrap justify-end gap-2">
                                <Button
                                    size="sm"
                                    variant="outline"
                                    disabled={busy}
                                    onClick={() =>
                                        setEditing({
                                            row,
                                            changes: {
                                                ...row.effectiveData,
                                            },
                                            keepDuplicate:
                                                row.duplicateResolution === "KEEP",
                                        })
                                    }
                                >
                                    Edit
                                </Button>

                                {row.reviewStatus === "PENDING" ? (
                                    <>
                                        <Button
                                            size="sm"
                                            variant="outline"
                                            disabled={busy}
                                            onClick={() =>
                                                performAction(row, "EXCLUDE")
                                            }
                                        >
                                            Exclude
                                        </Button>

                                        <Button
                                            size="sm"
                                            disabled={busy || !isReadyToApprove(row)}
                                            onClick={() =>
                                                performAction(row, "APPROVE")
                                            }
                                        >
                                            Approve
                                        </Button>
                                    </>
                                ) : (
                                    <Button
                                        size="sm"
                                        variant="outline"
                                        disabled={busy}
                                        onClick={() =>
                                            performAction(row, "RESET")
                                        }
                                    >
                                        Undo review
                                    </Button>
                                )}
                            </div>
                        )}
                    </Card>
                );
            })}

            <div className="flex items-center justify-between">
                <Button
                    variant="outline"
                    disabled={page <= 1 || busy || confirmOpen}
                    onClick={() => {
                        setPage(previous => previous - 1);
                        setSelected([]);
                        setEditing(null);
                    }}
                >
                    Previous
                </Button>

                <span className="text-sm text-muted-foreground">
                    Page {page} of{" "}
                    {Math.max(1, data.pagination.totalPages)}
                </span>

                <Button
                    variant="outline"
                    disabled={
                        busy ||
                        confirmOpen ||
                        page >= data.pagination.totalPages
                    }
                    onClick={() => {
                        setPage(previous => previous + 1);
                        setSelected([]);
                        setEditing(null);
                    }}
                >
                    Next
                </Button>
            </div>

            {editable && (
                <>
                    <Card className="space-y-3 p-4">
                        <p className="font-medium">
                            {summary.reviewComplete
                                ? "Review complete"
                                : `${summary.pending} transactions remaining`}
                        </p>

                        {confirmationBlocked ? (
                            <p role="alert" className="rounded-md border border-red-500/30 bg-red-500/5 p-3 text-sm text-red-700 dark:text-red-400">
                                {confirmationPolicy?.blockReason ?? "Confirmation policy is unavailable. Refresh reviews before confirming."}
                            </p>
                        ) : confirmationPolicy?.warning ? (
                            <p role="status" className="rounded-md border border-amber-500/30 bg-amber-500/5 p-3 text-sm text-amber-700 dark:text-amber-400">
                                {confirmationPolicy.warning}
                            </p>
                        ) : null}

                        <p className="text-sm text-muted-foreground">
                            {confirmationBlocked
                                ? "Confirmation is blocked by a statement validation check. Your existing review progress is preserved."
                                : editing
                                    ? "Save or cancel your current edit before confirming."
                                    : summary.readyForConfirmation
                                        ? "Your reviewed transactions are ready for confirmation."
                                        : summary.reviewComplete
                                            ? "There are no approved or excluded rows to finalize."
                                            : "Complete the required reviews and resolve possible duplicates before importing."}
                        </p>

                        <Button
                            disabled={!canConfirm}
                            className="w-full"
                            onClick={() => setConfirmOpen(true)}
                        >
                            {confirming && <Loader2 className="size-4 animate-spin" />}
                            {confirming
                                ? "Finalizing import..."
                                : summary.approved === 0
                                    ? "Finalize statement"
                                    : `Import ${summary.approved} transactions`}
                        </Button>
                    </Card>

                    <ConfirmationDialog
                        open={confirmOpen}
                        onOpenChange={open => {
                            if (!busy) setConfirmOpen(open);
                        }}
                        title="Confirm bank statement import?"
                        description={`${confirmationPolicy?.warning ? `${confirmationPolicy.warning} ` : ""}Up to ${summary.approved} approved transactions will be added to your financial records. ${summary.excluded} excluded, ${summary.exactDuplicates} exact duplicate and ${summary.rejected} rejected rows will be skipped. Final duplicate checks may reduce the imported count. This action cannot be undone as a single batch.`}
                        confirmLabel={summary.approved === 0 ? "Finalize statement" : "Confirm import"}
                        isLoading={busy}
                        onConfirm={handleConfirmStatement}
                    />
                </>
            )}
        </div>
    );
}
