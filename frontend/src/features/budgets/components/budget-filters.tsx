
"use client";

import { RotateCcw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";

import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";

import { MONTHS } from "@/lib/constants";

import type {
    BudgetStatus,
} from "../budget.types";

import {
    getCurrentBudgetPeriod,
} from "../budget.utils";

export type BudgetStatusFilter =
    | "ALL"
    | BudgetStatus;

export interface BudgetFilterValues {
    month: number;
    year: number;
    status: BudgetStatusFilter;
}

interface BudgetFiltersProps {
    filters: BudgetFilterValues;
    onChange: (
        filters: BudgetFilterValues
    ) => void;
}

const YEARS = Array.from(
    { length: 101 },
    (_, index) => 2100 - index
);

export function BudgetFilters({
    filters,
    onChange,
}: BudgetFiltersProps) {
    function update(
        patch: Partial<BudgetFilterValues>
    ) {
        onChange({
            ...filters,
            ...patch,
        });
    }

    return (
        <div className="grid items-end gap-3 rounded-xl border bg-card p-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="space-y-2">
                <Label htmlFor="budget-month">
                    Month
                </Label>

                <Select
                    value={String(filters.month)}
                    onValueChange={(value) =>
                        update({
                            month: Number(value),
                        })
                    }
                >
                    <SelectTrigger
                        id="budget-month"
                        className="w-full"
                    >
                        <SelectValue />
                    </SelectTrigger>

                    <SelectContent>
                        {MONTHS.map((month, index) => (
                            <SelectItem
                                key={month}
                                value={String(index + 1)}
                            >
                                {month}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
            </div>

            <div className="space-y-2">
                <Label htmlFor="budget-year">
                    Year
                </Label>

                <Select
                    value={String(filters.year)}
                    onValueChange={(value) =>
                        update({
                            year: Number(value),
                        })
                    }
                >
                    <SelectTrigger
                        id="budget-year"
                        className="w-full"
                    >
                        <SelectValue />
                    </SelectTrigger>

                    <SelectContent>
                        {YEARS.map((year) => (
                            <SelectItem
                                key={year}
                                value={String(year)}
                            >
                                {year}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
            </div>

            <div className="space-y-2">
                <Label htmlFor="budget-status">
                    Budget status
                </Label>

                <Select
                    value={filters.status}
                    onValueChange={(value) =>
                        update({
                            status: value as BudgetStatusFilter,
                        })
                    }
                >
                    <SelectTrigger
                        id="budget-status"
                        className="w-full"
                    >
                        <SelectValue />
                    </SelectTrigger>

                    <SelectContent>
                        <SelectItem value="ALL">
                            All budgets
                        </SelectItem>

                        <SelectItem value="ON_TRACK">
                            On track
                        </SelectItem>

                        <SelectItem value="WARNING">
                            Near limit
                        </SelectItem>

                        <SelectItem value="EXCEEDED">
                            Exceeded
                        </SelectItem>
                    </SelectContent>
                </Select>
            </div>

            <Button
                variant="outline"
                onClick={() =>
                    onChange({
                        ...getCurrentBudgetPeriod(),
                        status: "ALL",
                    })
                }
            >
                <RotateCcw className="size-4" />
                Current month
            </Button>
        </div>
    );
}
