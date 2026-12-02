"use client";

import type { ComponentProps } from "react";

import { Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";

type LoadingButtonProps =
    ComponentProps<typeof Button> & {
        loading?: boolean;
        loadingText?: string;
    };

export function LoadingButton({
    loading = false,
    loadingText,
    disabled,
    children,
    ...props
}: LoadingButtonProps) {
    return (
        <Button
            {...props}
            disabled={disabled || loading}
            aria-busy={loading}
        >
            {loading && (
                <Loader2
                    className="size-4 animate-spin"
                    aria-hidden="true"
                />
            )}

            {loading && loadingText
                ? loadingText
                : children}
        </Button>
    );
}