
import {
    PageHeader,
} from "@/components/shared/page-header";

import {
    ReceiptUpload,
} from "./receipt-upload";

import {
    ReceiptHistory,
} from "./receipt-history";

export function ReceiptsPage() {
    return (
        <div className="min-w-0 space-y-6">
            <PageHeader
                title="AI receipt scanner"
                description="Scan receipts, review AI-extracted details and convert them into financial transactions."
            />

            <ReceiptUpload />

            <ReceiptHistory />
        </div>
    );
}
