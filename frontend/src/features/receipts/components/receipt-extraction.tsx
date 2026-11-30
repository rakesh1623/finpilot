
import {
    Sparkles,
    AlertTriangle,
    ImageOff,
} from "lucide-react";

import {
    Card,
    CardHeader,
    CardTitle,
    CardDescription,
    CardContent,
} from "@/components/ui/card";

import {
    Alert,
    AlertTitle,
    AlertDescription,
} from "@/components/ui/alert";

import {
    formatCurrency,
} from "@/lib/formatters";

import {
    getPaymentMethodLabel,
} from "../receipt.utils";

import type {
    ReceiptExtractedData,
} from "../receipt.types";

export function ReceiptExtraction({
    data,
}: {
    data: ReceiptExtractedData;
}) {
    const fields = [
        {
            label: "Merchant",
            value: data.merchant,
        },
        {
            label: "Amount",
            value:
                data.amount && data.currency
                    ? formatCurrency(
                        data.amount,
                        data.currency
                    )
                    : data.amount,
        },
        {
            label: "Currency",
            value: data.currency,
        },
        {
            label: "Transaction date",
            value: data.date,
        },
        {
            label: "Description",
            value: data.description,
        },
        {
            label: "Transaction type",
            value: data.type,
        },
        {
            label: "Suggested category",
            value: data.suggestedCategory,
        },
        {
            label: "Payment method",
            value: getPaymentMethodLabel(
                data.paymentMethod
            ),
        },
        {
            label: "Reference number",
            value: data.referenceNumber,
        },
    ];

    return (
        <Card>
            <CardHeader>
                <CardTitle className="flex items-center gap-2">
                    <Sparkles className="size-5 text-teal-500" />
                    AI extraction
                </CardTitle>

                <CardDescription>
                    Original information extracted
                    by the AI vision model.
                </CardDescription>
            </CardHeader>

            <CardContent className="space-y-5">
                <div className="grid gap-4 sm:grid-cols-2">
                    {fields.map((field) => (
                        <div
                            key={field.label}
                            className="space-y-1"
                        >
                            <p className="text-xs text-muted-foreground">
                                {field.label}
                            </p>

                            <p className="wrap-break-word text-sm font-medium">
                                {field.value || "Not detected"}
                            </p>
                        </div>
                    ))}
                </div>

                {data.warnings?.length > 0 && (
                    <Alert>
                        <AlertTriangle className="size-4 text-amber-500" />

                        <AlertTitle>
                            Extraction warnings
                        </AlertTitle>

                        <AlertDescription>
                            <ul className="list-disc space-y-1 pl-4">
                                {data.warnings.map(
                                    (warning, index) => (
                                        <li key={index}>
                                            {warning}
                                        </li>
                                    )
                                )}
                            </ul>
                        </AlertDescription>
                    </Alert>
                )}

                <div className="flex items-start gap-2 rounded-lg bg-muted/30 p-3">
                    <ImageOff className="mt-0.5 size-4 shrink-0 text-muted-foreground" />

                    <p className="text-xs text-muted-foreground">
                        The original image is not retained
                        by FinPilot. Extracted information
                        remains available for review.
                    </p>
                </div>
            </CardContent>
        </Card>
    );
}
