
"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import {
    ArrowLeft,
    ArrowRight,
    ScanLine,
    AlertTriangle,
    CheckCircle2,
    Loader2,
    Trash2,
    RefreshCw,
    Info,
} from "lucide-react";

import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

import {
    Card,
    CardContent,
} from "@/components/ui/card";

import {
    Alert,
    AlertTitle,
    AlertDescription,
} from "@/components/ui/alert";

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
    useGetReceiptQuery,
    useConfirmReceiptMutation,
    useCancelReceiptMutation,
} from "../receiptApi";

import {
    ReceiptExtraction,
} from "./receipt-extraction";

import {
    ReceiptReviewForm,
} from "./receipt-review-form";

import {
    ReceiptStatusBadge,
} from "./receipt-status-badge";

import {
    receiptReviewSchema,
} from "../receipt.schema";

import {
    getReceiptFormDefaults,
} from "../receipt.utils";

import {
    formatCurrency,
} from "@/lib/formatters";

import {
    getApiErrorMessage,
} from "@/lib/api-error";

export function ReceiptReview({
    id,
}: {
    id: string;
}) {
    const router = useRouter();

    const [dirty, setDirty] =
        useState(false);

    const [confirmOpen, setConfirmOpen] =
        useState(false);

    const [cancelOpen, setCancelOpen] =
        useState(false);

    const [finalizing, setFinalizing] =
        useState(false);

    const query = useGetReceiptQuery(
        id,
        {
            refetchOnFocus: false,
            refetchOnReconnect: true,
            refetchOnMountOrArgChange: true,
        }
    );

    const [confirmReceipt, confirmState] =
        useConfirmReceiptMutation();

    const [cancelReceipt, cancelState] =
        useCancelReceiptMutation();

    const receipt =
        query.currentData?.data;

    const busy =
        finalizing ||
        confirmState.isLoading ||
        cancelState.isLoading;

    const completed =
        receipt?.status === "COMPLETED";

    const savedDetailsValid =
        receipt
            ? receiptReviewSchema.safeParse(
                getReceiptFormDefaults(
                    receipt.reviewedData
                )
            ).success &&
            receipt.reviewedData.currency === "INR" &&
            receipt.reviewedData.type != null
            : false;

    const canConfirm =
        receipt?.status === "REVIEW" &&
        savedDetailsValid &&
        !receipt.duplicateDetected &&
        !dirty &&
        !busy &&
        !query.isFetching &&
        !query.isError;

    async function refreshReceipt() {
        try {
            await query.refetch().unwrap();
        } catch {
            // Query error state provides retry.
        }
    }

    async function handleConfirm() {
        if (!canConfirm) return;

        setFinalizing(true);

        try {
            await confirmReceipt(id).unwrap();

            setConfirmOpen(false);

            toast.success(
                "Transaction created successfully"
            );
        } catch (error) {
            setConfirmOpen(false);

            toast.error(
                getApiErrorMessage(error)
            );
        } finally {
            await refreshReceipt();

            setFinalizing(false);
        }
    }

    async function handleCancel() {
        if (
            busy ||
            receipt?.status !== "REVIEW"
        ) {
            return;
        }

        setFinalizing(true);

        try {
            await cancelReceipt(id).unwrap();

            setCancelOpen(false);

            toast.success(
                "Receipt scan cancelled"
            );

            router.replace("/receipts");
        } catch (error) {
            toast.error(
                getApiErrorMessage(error)
            );

            setFinalizing(false);
        }
    }

    if (query.isError && !receipt) {
        return (
            <div className="space-y-4">
                <Button variant="outline" asChild>
                    <Link href="/receipts">
                        <ArrowLeft className="size-4" />
                        Back to receipts
                    </Link>
                </Button>

                <SectionError
                    title="Unable to load receipt"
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
    if (query.isLoading || (query.isFetching && !receipt)) {
        return (
            <div className="space-y-4">
                <Skeleton className="h-12 w-64" />
                <Skeleton className="h-24" />

                <div className="grid gap-4 xl:grid-cols-2">
                    <Skeleton className="h-96" />
                    <Skeleton className="h-96" />
                </div>
            </div>
        );
    }

    if (!receipt) {
        return (
            <SectionError
                title="Receipt data unavailable"
                message="The server returned an unexpected receipt response."
                onRetry={() => void query.refetch()}
            />
        );
    }

    return (
        <div className="min-w-0 space-y-6">
            <Button variant="outline" asChild>
                <Link href="/receipts">
                    <ArrowLeft className="size-4" />
                    Back to receipts
                </Link>
            </Button>

            <PageHeader
                title={
                    completed
                        ? "Receipt details"
                        : "Review receipt"
                }
                description={
                    completed
                        ? "View the extracted and confirmed information."
                        : "Verify AI-extracted information before creating a transaction."
                }
                actions={
                    <Button
                        variant="outline"
                        size="icon"
                        aria-label="Refresh receipt"
                        disabled={
                            dirty ||
                            busy ||
                            query.isFetching
                        }
                        onClick={() =>
                            void refreshReceipt()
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
                        <ScanLine className="size-10 shrink-0 text-teal-500" />

                        <div className="min-w-0 flex-1">
                            <p className="break-all font-semibold">
                                {receipt.filename}
                            </p>

                            <p className="text-sm text-muted-foreground">
                                AI-powered receipt extraction
                            </p>
                        </div>

                        <ReceiptStatusBadge
                            status={receipt.status}
                        />
                    </div>
                </CardContent>
            </Card>

            {query.isError && (
                <SectionError
                    title="Unable to refresh receipt"
                    message={getApiErrorMessage(
                        query.error
                    )}
                    onRetry={() =>
                        void refreshReceipt()
                    }
                />
            )}

            {!completed &&
                receipt.duplicateDetected && (
                    <Alert>
                        <AlertTriangle className="size-4 text-amber-500" />

                        <AlertTitle>
                            Duplicate transaction detected
                        </AlertTitle>

                        <AlertDescription>
                            A matching transaction already
                            exists in your account.

                            Review the existing transaction.
                            If the extracted details are
                            incorrect, correct them and
                            save again to recheck duplicates.

                            <Button
                                variant="outline"
                                size="sm"
                                className="mt-3"
                                asChild
                            >
                                <Link href="/transactions">
                                    View transactions
                                </Link>
                            </Button>
                        </AlertDescription>
                    </Alert>
                )}

            {!completed && dirty && (
                <Alert>
                    <Info className="size-4" />

                    <AlertTitle>
                        Unsaved changes
                    </AlertTitle>

                    <AlertDescription>
                        Save reviewed details before
                        confirming the transaction.
                    </AlertDescription>
                </Alert>
            )}

            {!completed &&
                !savedDetailsValid &&
                !dirty && (
                    <Alert>
                        <Info className="size-4" />

                        <AlertTitle>
                            Review required
                        </AlertTitle>

                        <AlertDescription>
                            Some transaction fields are
                            missing or unsupported. Complete
                            the form and save your corrections.
                        </AlertDescription>
                    </Alert>
                )}

            {completed && (
                <Alert className="border-emerald-500/30 bg-emerald-500/5">
                    <CheckCircle2 className="size-4 text-emerald-500" />

                    <AlertTitle>
                        Transaction confirmed
                    </AlertTitle>

                    <AlertDescription>
                        This receipt has already been
                        converted into a financial
                        transaction.
                    </AlertDescription>
                </Alert>
            )}

            <div className="grid items-start gap-6 xl:grid-cols-2">
                <ReceiptExtraction
                    data={receipt.extractedData}
                />

                <ReceiptReviewForm
                    key={`${receipt.id}:${receipt.status}`}
                    receipt={receipt}
                    disabled={busy}
                    onDirtyChange={setDirty}
                    onSaved={() =>
                        void refreshReceipt()
                    }
                />
            </div>

            {!completed && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4">
                    <div>
                        <p className="font-medium">
                            Ready to create transaction?
                        </p>

                        <p className="text-sm text-muted-foreground">
                            Confirm only after verifying
                            all financial details.
                        </p>
                    </div>

                    <div className="flex flex-wrap gap-2">
                        <Button
                            variant="outline"
                            disabled={busy || query.isFetching}
                            onClick={() =>
                                setCancelOpen(true)
                            }
                        >
                            <Trash2 className="size-4" />
                            Cancel receipt
                        </Button>

                        <Button
                            disabled={!canConfirm}
                            onClick={() =>
                                setConfirmOpen(true)
                            }
                        >
                            {busy ? (
                                <Loader2 className="size-4 animate-spin" />
                            ) : (
                                <CheckCircle2 className="size-4" />
                            )}

                            Confirm transaction
                        </Button>
                    </div>
                </div>
            )}

            {completed && (
                <div className="flex flex-wrap justify-end gap-2">
                    <Button variant="outline" asChild>
                        <Link href="/receipts">
                            Scan another receipt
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

            <ConfirmationDialog
                open={confirmOpen}
                onOpenChange={(open) => {
                    if (!busy) {
                        setConfirmOpen(open);
                    }
                }}
                title="Confirm receipt transaction?"
                description={`A transaction of ${receipt.reviewedData.amount
                    ? formatCurrency(
                        receipt.reviewedData.amount,
                        receipt.reviewedData.currency ??
                        "INR"
                    )
                    : "the reviewed amount"
                    } will be added to your account. Please verify the merchant, date, category and transaction type.`}
                confirmLabel="Confirm transaction"
                isLoading={busy}
                onConfirm={handleConfirm}
            />

            <ConfirmationDialog
                open={cancelOpen}
                onOpenChange={(open) => {
                    if (!busy) {
                        setCancelOpen(open);
                    }
                }}
                title="Cancel receipt scan?"
                description="This receipt and its reviewed information will be deleted. Existing financial transactions will not be affected."
                confirmLabel="Cancel receipt"
                isLoading={busy}
                onConfirm={handleCancel}
            />
        </div>
    );
}
