
import { Badge } from "@/components/ui/badge";

import type {
    ReceiptStatus,
} from "../receipt.types";

export function ReceiptStatusBadge({
    status,
}: {
    status: ReceiptStatus;
}) {
    const completed = status === "COMPLETED";

    return (
        <Badge
            variant="outline"
            className={
                completed
                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                    : "border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400"
            }
        >
            {completed
                ? "Completed"
                : "Ready for review"}
        </Badge>
    );
}
