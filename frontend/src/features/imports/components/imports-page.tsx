
import {
    PageHeader,
} from "@/components/shared/page-header";

import {
    ImportUpload,
} from "./import-upload";

import {
    ImportHistory,
} from "./import-history";

export function ImportsPage() {
    return (
        <div className="min-w-0 space-y-6">
            <PageHeader
                title="Import transactions"
                description="Upload, review and import financial records from CSV and Excel files."
            />

            <ImportUpload />

            <ImportHistory />
        </div>
    );
}
