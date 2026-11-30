
import type { Metadata } from "next";

import {
    ReceiptsPage,
} from "@/features/receipts/components/receipts-page";

export const metadata: Metadata = {
    title: "AI receipt scanner",
};

export default function Page() {
    return <ReceiptsPage />;
}
