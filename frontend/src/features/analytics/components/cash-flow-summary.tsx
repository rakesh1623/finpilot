
import {
    ArrowDownLeft,
    ArrowUpRight,
    Wallet,
} from "lucide-react";

import {
    Card,
    CardHeader,
    CardTitle,
    CardDescription,
    CardContent,
} from "@/components/ui/card";

import {
    formatCurrency,
} from "@/lib/formatters";

import type {
    CashFlowSummary as CashFlowData,
} from "../analytics.types";

interface CashFlowSummaryProps {
    data: CashFlowData;
}

export function CashFlowSummary({
    data,
}: CashFlowSummaryProps) {
    const metrics = [
        {
            label: "Recorded inflow",
            value: data.inflow,
            icon: ArrowDownLeft,
        },
        {
            label: "Recorded outflow",
            value: data.outflow,
            icon: ArrowUpRight,
        },
        {
            label: "Net recorded cash flow",
            value: data.netCashFlow,
            icon: Wallet,
        },
    ];

    return (
        <Card>

            <CardHeader>
                <CardTitle>
                    Cash flow summary
                </CardTitle>

                <CardDescription>
                    Includes recorded transfers, investments,
                    repayments, refunds and other financial
                    movements.
                </CardDescription>
            </CardHeader>

            <CardContent>

                <div className="grid gap-4 sm:grid-cols-3">

                    {metrics.map((metric) => (
                        <div
                            key={metric.label}
                            className="space-y-2 rounded-lg border p-4"
                        >
                            <div className="flex items-center justify-between gap-2">

                                <p className="text-xs text-muted-foreground">
                                    {metric.label}
                                </p>

                                <metric.icon className="size-4 shrink-0 text-muted-foreground" />

                            </div>

                            <p className="text-xl font-semibold tabular-nums">
                                {formatCurrency(
                                    metric.value,
                                    data.currency
                                )}
                            </p>
                        </div>
                    ))}

                </div>

                <p className="mt-4 text-xs text-muted-foreground">
                    These figures represent recorded cash
                    movements, not a verified bank balance.
                </p>

            </CardContent>

        </Card>
    );
}
