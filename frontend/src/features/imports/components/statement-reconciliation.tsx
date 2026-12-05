
import {
    ShieldCheck,
    AlertTriangle,
    Info,
} from "lucide-react";

import {
    Card,
    CardContent,
    CardHeader,
    CardTitle,
    CardDescription,
} from "@/components/ui/card";

import {
    formatCurrency,
} from "@/lib/formatters";

import type {
    ImportBatch,
} from "../import.types";

interface StatementReconciliationProps {
    batch: ImportBatch;
}

export function StatementReconciliation({
    batch,
}: StatementReconciliationProps) {
    const report = batch.reconciliation;

    if (!report) return null;

    const passed =
        report.status === "PASSED";

    const failed =
        report.status === "FAILED";

    const partial =
        report.status === "PARTIAL";

    const Icon =
        passed
            ? ShieldCheck
            : failed || partial
                ? AlertTriangle
                : Info;

    const statusText =
        passed
            ? "Statement reconciled"
            : failed
                ? "Reconciliation failed"
                : partial
                    ? "Partial reconciliation"
                    : "Reconciliation unavailable";

    const metrics = [
        {
            label: "Opening balance",
            value: report.openingBalance,
        },
        {
            label: "Closing balance",
            value: report.closingBalance,
        },
        {
            label: "Total withdrawals",
            value: report.debitTotal,
        },
        {
            label: "Total deposits",
            value: report.creditTotal,
        },
    ];

    return (
        <Card>

            <CardHeader>
                <div className="flex items-start gap-3">

                    <Icon
                        className={
                            passed
                                ? "size-6 shrink-0 text-emerald-600"
                                : failed
                                    ? "size-6 shrink-0 text-red-500"
                                    : partial
                                        ? "size-6 shrink-0 text-amber-500"
                                        : "size-6 shrink-0 text-muted-foreground"
                        }
                    />

                    <div className="space-y-1">
                        <CardTitle>
                            {statusText}
                        </CardTitle>

                        <CardDescription>
                            {[
                                batch.sourceBank,
                                batch.documentType,
                                batch.sourceAccountLast4
                                    ? `Account •••• ${batch.sourceAccountLast4}`
                                    : null,
                            ]
                                .filter(Boolean)
                                .join(" · ")}
                        </CardDescription>
                    </div>

                </div>
            </CardHeader>

            <CardContent className="space-y-4">

                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">

                    {metrics.map((metric) => (
                        <div
                            key={metric.label}
                            className="rounded-lg border p-3"
                        >
                            <p className="text-xs text-muted-foreground">
                                {metric.label}
                            </p>

                            <p className="mt-1 text-lg font-semibold tabular-nums">
                                {metric.value !== undefined
                                    ? formatCurrency(
                                        metric.value,
                                        "INR"
                                    )
                                    : "—"}
                            </p>
                        </div>
                    ))}

                </div>

                <div className="grid gap-3 sm:grid-cols-3">

                    <div>
                        <p className="text-xs text-muted-foreground">
                            Source transactions
                        </p>

                        <p className="font-semibold tabular-nums">
                            {report.transactionCount}
                        </p>
                    </div>

                    <div>
                        <p className="text-xs text-muted-foreground">
                            Debit transactions
                        </p>

                        <p className="font-semibold tabular-nums">
                            {report.debitCount ?? "—"}
                        </p>
                    </div>

                    <div>
                        <p className="text-xs text-muted-foreground">
                            Credit transactions
                        </p>

                        <p className="font-semibold tabular-nums">
                            {report.creditCount ?? "—"}
                        </p>
                    </div>

                </div>

                <div className="space-y-2 border-t pt-4">

                    <p className="text-sm">
                        Running balance mismatches:{" "}
                        {report.balanceMismatchCount ?? "Not checked"}
                    </p>

                    <p className="text-sm">
                        Statement summary:{" "}
                        {report.summaryVerified
                            ? "Verified"
                            : "Not independently verified"}
                    </p>

                    {batch.status === "REVIEW" && (
                        <p className={`rounded-md border p-3 text-sm ${passed
                                ? "border-emerald-500/30 text-emerald-700 dark:text-emerald-400"
                                : partial
                                    ? "border-amber-500/30 text-amber-700 dark:text-amber-400"
                                    : "border-red-500/30 text-red-700 dark:text-red-400"
                            }`}>
                            {passed
                                ? "Confirmation requires a valid reconciliation report and completed transaction reviews."
                                : partial
                                    ? "Partial reconciliation: verify the source statement. Confirmation is permitted only if the backend validates the report and all reviews are complete."
                                    : "Confirmation is blocked. Upload a statement with verifiable reconciliation."}
                        </p>
                    )}

                    {partial && (
                        <p className="text-xs text-muted-foreground">
                            Running balances were checked.
                            The opening balance was derived
                            from the extracted transactions.
                        </p>
                    )}

                    {(Array.isArray(report.errors) ? report.errors : []).filter(error => typeof error === "string").map((error, index) => (
                        <p
                            key={index}
                            className="text-sm text-amber-700 dark:text-amber-400"
                        >
                            {error}
                        </p>
                    ))}

                </div>

            </CardContent>

        </Card>
    );
}
