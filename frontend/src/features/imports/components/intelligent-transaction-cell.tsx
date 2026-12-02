
import {
    ChevronDown,
    Sparkles,
} from "lucide-react";

import {
    readImportIntelligence,
} from "../import-intelligence.utils";

interface IntelligentTransactionCellProps {
    rawData: Record<string, unknown>;
}

export function IntelligentTransactionCell({
    rawData,
}: IntelligentTransactionCellProps) {
    const data =
        readImportIntelligence(rawData);

    const title =
        data.description ||
        "Unclassified bank transaction";

    return (
        <div className="min-w-0 space-y-1 whitespace-normal">

            <p className="text-sm font-medium wrap-anywhere">
                {title}
            </p>

            {!data.merchant &&
                data.counterparty && (
                    <p className="text-xs text-muted-foreground wrap-anywhere">
                        Counterparty: {data.counterparty}
                    </p>
                )}

            <div className="flex flex-wrap items-center gap-2">

                {data.paymentMethod &&
                    data.paymentMethod !==
                    "UNKNOWN" && (
                        <span className="rounded-md bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                            {data.paymentMethod}
                        </span>
                    )}

                <span
                    className={
                        data.nature === "REGULAR"
                            ? "text-xs text-muted-foreground"
                            : "text-xs text-amber-700 dark:text-amber-400"
                    }
                >
                    {data.natureLabel}
                </span>

            </div>

            {data.hasClassification && (
                <p className="flex items-center gap-1 text-xs text-teal-700 dark:text-teal-400">
                    <Sparkles className="size-3 shrink-0" />

                    {data.confidence === "STRONG"
                        ? "Strong rule match"
                        : data.confidence === "TENTATIVE"
                            ? "Tentative suggestion"
                            : "Needs manual review"}
                </p>
            )}

            {data.originalNarration && (
                <details className="group">

                    <summary className="flex cursor-pointer list-none items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
                        <ChevronDown className="size-3 shrink-0 transition-transform group-open:rotate-180" />

                        Original narration
                    </summary>

                    <div className="mt-2 space-y-2 rounded-md bg-muted/50 p-2">

                        <p className="whitespace-pre-wrap text-xs text-muted-foreground wrap-anywhere">
                            {data.originalNarration}
                        </p>

                        {data.reason && (
                            <p className="border-t pt-2 text-xs text-muted-foreground">
                                Classification reason:{" "}
                                {data.reason}
                            </p>
                        )}

                    </div>

                </details>
            )}

            {rawData.sourceDocumentType === "PDF" &&
                typeof rawData.sourcePage ===
                "string" && (
                    <p className="text-xs text-muted-foreground">
                        PDF page {rawData.sourcePage}

                        {typeof rawData.sourceEndPage ===
                            "string" &&
                            rawData.sourceEndPage !==
                            rawData.sourcePage
                            ? ` – ${rawData.sourceEndPage}`
                            : ""}
                    </p>
                )}

        </div>
    );
}
