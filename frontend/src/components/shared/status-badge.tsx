import { cn } from "@/lib/utils";

type StatusTone =
    | "success"
    | "warning"
    | "danger"
    | "info"
    | "neutral";

interface StatusBadgeProps {
    label: string;
    tone?: StatusTone;
    className?: string;
}

const toneClasses: Record<StatusTone, string> = {
    success:
        "border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",

    warning:
        "border-amber-500/25 bg-amber-500/10 text-amber-700 dark:text-amber-400",

    danger:
        "border-red-500/25 bg-red-500/10 text-red-700 dark:text-red-400",

    info:
        "border-blue-500/25 bg-blue-500/10 text-blue-700 dark:text-blue-400",

    neutral:
        "border-border bg-muted text-muted-foreground",
};

export function StatusBadge({
    label,
    tone = "neutral",
    className,
}: StatusBadgeProps) {
    return (
        <span
            className={cn(
                "inline-flex items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-medium",
                toneClasses[tone],
                className
            )}
        >
            {label}
        </span>
    );
}