
import {
    List,
    CheckCircle2,
    Copy,
    CircleX,
    Database,
} from "lucide-react";

import {
    Card,
    CardContent,
} from "@/components/ui/card";

import { cn } from "@/lib/utils";

import type {
    ImportBatch,
    ImportSummary as ImportSummaryData,
} from "../import.types";

interface ImportSummaryProps {
    batch: ImportBatch;
    summary: ImportSummaryData;
}

export function ImportSummary({
    batch,
    summary,
}: ImportSummaryProps) {
    const cards = [
        {
            label: "Total rows",
            value: batch.totalRows,
            icon: List,
            className: "",
        },
        {
            label: "Ready to import",
            value: summary.readyToImport,
            icon: CheckCircle2,
            className:
                "text-teal-600 dark:text-teal-400",
        },
        {
            label: "Duplicates",
            value: summary.duplicates,
            icon: Copy,
            className:
                "text-amber-600 dark:text-amber-400",
        },
        {
            label: "Rejected",
            value: summary.rejected,
            icon: CircleX,
            className: "text-destructive",
        },
        {
            label: "Imported",
            value: summary.imported,
            icon: Database,
            className:
                "text-emerald-600 dark:text-emerald-400",
        },
    ];

    return (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
            {cards.map((item) => (
                <Card key={item.label}>
                    <CardContent className="space-y-3">
                        <div className="flex items-center justify-between gap-2">
                            <p className="text-sm text-muted-foreground">
                                {item.label}
                            </p>

                            <item.icon className="size-4 shrink-0 text-muted-foreground" />
                        </div>

                        <p
                            className={cn(
                                "text-3xl font-bold tabular-nums",
                                item.className
                            )}
                        >
                            {item.value}
                        </p>
                    </CardContent>
                </Card>
            ))}
        </div>
    );
}
