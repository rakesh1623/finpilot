
"use client";

import {
    ChevronLeft,
    ChevronRight,
} from "lucide-react";

import { Button } from "@/components/ui/button";

import type {
    Pagination,
} from "@/types/api.types";

interface PaginationControlsProps {
    pagination: Pagination;
    onPageChange: (page: number) => void;
    disabled?: boolean;
}

export function PaginationControls({
    pagination,
    onPageChange,
    disabled = false,
}: PaginationControlsProps) {
    const {
        page,
        limit,
        total,
        totalPages,
    } = pagination;

    const start =
        total === 0
            ? 0
            : (page - 1) * limit + 1;

    const end = Math.min(
        page * limit,
        total
    );

    return (
        <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">
                Showing {start}–{end} of {total} results
            </p>

            <div className="flex items-center gap-2">
                <Button
                    variant="outline"
                    size="icon"
                    aria-label="Previous page"
                    disabled={disabled || page <= 1}
                    onClick={() => onPageChange(page - 1)}
                >
                    <ChevronLeft className="size-4" />
                </Button>

                <span className="px-2 text-sm tabular-nums">
                    Page {page} of {Math.max(1, totalPages)}
                </span>

                <Button
                    variant="outline"
                    size="icon"
                    aria-label="Next page"
                    disabled={
                        disabled ||
                        page >= totalPages
                    }
                    onClick={() => onPageChange(page + 1)}
                >
                    <ChevronRight className="size-4" />
                </Button>
            </div>
        </div>
    );
}
