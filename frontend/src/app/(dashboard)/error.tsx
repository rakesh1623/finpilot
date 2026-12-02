"use client";

import { useEffect } from "react";

import {
    AlertTriangle,
    RefreshCw,
} from "lucide-react";

import { Button } from "@/components/ui/button";

interface DashboardErrorProps {
    error: Error & {
        digest?: string;
    };
    reset: () => void;
}

export default function DashboardError({
    error,
    reset,
}: DashboardErrorProps) {
    useEffect(() => {
        if (process.env.NODE_ENV === "development") {
            console.error("Dashboard rendering error:", error);
        }
    }, [error]);

    return (
        <div className="flex min-h-[60vh] flex-col items-center justify-center p-6 text-center">

            <div className="mb-4 flex size-16 items-center justify-center rounded-2xl bg-red-500/10">
                <AlertTriangle className="size-8 text-red-500" />
            </div>

            <h2 className="text-xl font-semibold">
                Something went wrong
            </h2>

            <p className="mt-2 max-w-md text-sm text-muted-foreground">
                We couldn&apos;t display this page.
                Please try loading it again.
            </p>

            <Button
                onClick={reset}
                className="mt-6 gap-2"
            >
                <RefreshCw className="size-4" />
                Try again
            </Button>

            {error.digest && (
                <p className="mt-4 text-xs text-muted-foreground">
                    Reference: {error.digest}
                </p>
            )}

        </div>
    );
}