
import { Badge } from "@/components/ui/badge";

import type {
    ImportBatchStatus,
    ImportRowStatus,
} from "../import.types";

type Status =
    | ImportBatchStatus
    | ImportRowStatus;

const STATUS_CONFIG: Record<
    Status,
    {
        label: string;
        className: string;
    }
> = {
    PROCESSING: {
        label: "Processing",
        className:
            "border-blue-500/30 bg-blue-500/10 text-blue-600 dark:text-blue-400",
    },

    REVIEW: {
        label: "Ready for review",
        className:
            "border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400",
    },

    COMPLETED: {
        label: "Completed",
        className:
            "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
    },

    FAILED: {
        label: "Failed",
        className:
            "border-destructive/30 bg-destructive/10 text-destructive",
    },

    PENDING: {
        label: "Ready",
        className:
            "border-teal-500/30 bg-teal-500/10 text-teal-600 dark:text-teal-400",
    },

    IMPORTED: {
        label: "Imported",
        className:
            "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
    },

    DUPLICATE: {
        label: "Duplicate",
        className:
            "border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400",
    },

    REJECTED: {
        label: "Rejected",
        className:
            "border-destructive/30 bg-destructive/10 text-destructive",
    },

    EXCLUDED: {
        label: "Excluded",
        className:
            "border-muted-foreground/20 bg-muted text-muted-foreground",
    },
};

export function ImportStatusBadge({
    status,
}: {
    status: Status;
}) {
    const config = STATUS_CONFIG[status];

    return (
        <Badge
            variant="outline"
            className={config.className}
        >
            {config.label}
        </Badge>
    );
}
