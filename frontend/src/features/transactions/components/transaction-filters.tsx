
"use client";

import {
    Search,
    RotateCcw,
} from "lucide-react";

import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";

import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";

import type {
    Category,
} from "@/types/api.types";

export interface TransactionFilterValues {
    search: string;
    type: "ALL" | "INCOME" | "EXPENSE";
    categoryId: string;
    from: string;
    to: string;
    sort: "newest" | "oldest";
    limit: number;
}

export const DEFAULT_TRANSACTION_FILTERS:
    TransactionFilterValues = {
    search: "",
    type: "ALL",
    categoryId: "",
    from: "",
    to: "",
    sort: "newest",
    limit: 10,
};

interface TransactionFiltersProps {
    filters: TransactionFilterValues;
    categories: Category[];
    onChange: (
        filters: TransactionFilterValues
    ) => void;
}

export function TransactionFilters({
    filters,
    categories,
    onChange,
}: TransactionFiltersProps) {
    const availableCategories =
        categories.filter(
            (category) =>
                filters.type === "ALL" ||
                category.type === filters.type
        );

    const invalidRange =
        Boolean(filters.from && filters.to) &&
        filters.from > filters.to;

    function update(
        patch: Partial<TransactionFilterValues>
    ) {
        onChange({
            ...filters,
            ...patch,
        });
    }

    return (
        <div className="space-y-4 rounded-xl border bg-card p-4">
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <div className="relative">
                    <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />

                    <Input
                        aria-label="Search transactions"
                        className="pl-9"
                        placeholder="Search transactions..."
                        maxLength={100}
                        value={filters.search}
                        onChange={(event) =>
                            update({ search: event.target.value })
                        }
                    />
                </div>

                <Select
                    value={filters.type}
                    onValueChange={(value) =>
                        update({
                            type: value as TransactionFilterValues["type"],
                            categoryId: "",
                        })
                    }
                >
                    <SelectTrigger
                        className="w-full"
                        aria-label="Filter by transaction type"
                    >
                        <SelectValue />
                    </SelectTrigger>

                    <SelectContent>
                        <SelectItem value="ALL">
                            All types
                        </SelectItem>

                        <SelectItem value="INCOME">
                            Income
                        </SelectItem>

                        <SelectItem value="EXPENSE">
                            Expense
                        </SelectItem>
                    </SelectContent>
                </Select>

                <Select
                    value={filters.categoryId || "ALL"}
                    onValueChange={(value) =>
                        update({
                            categoryId:
                                value === "ALL" ? "" : value,
                        })
                    }
                >
                    <SelectTrigger
                        className="w-full"
                        aria-label="Filter by category"
                    >
                        <SelectValue />
                    </SelectTrigger>

                    <SelectContent>
                        <SelectItem value="ALL">
                            All categories
                        </SelectItem>

                        {availableCategories.map((category) => (
                            <SelectItem
                                key={category.id}
                                value={category.id}
                            >
                                {category.name}
                                {filters.type === "ALL"
                                    ? ` (${category.type.toLowerCase()})`
                                    : ""}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>

                <Select
                    value={filters.sort}
                    onValueChange={(value) =>
                        update({
                            sort: value as "newest" | "oldest",
                        })
                    }
                >
                    <SelectTrigger
                        className="w-full"
                        aria-label="Sort transactions"
                    >
                        <SelectValue />
                    </SelectTrigger>

                    <SelectContent>
                        <SelectItem value="newest">
                            Newest first
                        </SelectItem>

                        <SelectItem value="oldest">
                            Oldest first
                        </SelectItem>
                    </SelectContent>
                </Select>
            </div>

            <div className="grid items-end gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <div className="space-y-2">
                    <Label htmlFor="filter-from">
                        From date
                    </Label>

                    <Input
                        id="filter-from"
                        type="date"
                        value={filters.from}
                        onChange={(event) =>
                            update({ from: event.target.value })
                        }
                    />
                </div>

                <div className="space-y-2">
                    <Label htmlFor="filter-to">
                        To date
                    </Label>

                    <Input
                        id="filter-to"
                        type="date"
                        value={filters.to}
                        onChange={(event) =>
                            update({ to: event.target.value })
                        }
                    />
                </div>

                <div className="space-y-2">
                    <Label htmlFor="filter-limit">
                        Results per page
                    </Label>

                    <Select
                        value={String(filters.limit)}
                        onValueChange={(value) =>
                            update({ limit: Number(value) })
                        }
                    >
                        <SelectTrigger
                            id="filter-limit"
                            className="w-full"
                        >
                            <SelectValue />
                        </SelectTrigger>

                        <SelectContent>
                            {[10, 20, 50].map((limit) => (
                                <SelectItem
                                    key={limit}
                                    value={String(limit)}
                                >
                                    {limit} per page
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>

                <Button
                    variant="outline"
                    onClick={() =>
                        onChange({
                            ...DEFAULT_TRANSACTION_FILTERS,
                        })
                    }
                >
                    <RotateCcw className="size-4" />
                    Reset filters
                </Button>
            </div>

            {invalidRange && (
                <p role="alert" className="text-sm text-destructive">
                    From date cannot be after To date.
                </p>
            )}
        </div>
    );
}
