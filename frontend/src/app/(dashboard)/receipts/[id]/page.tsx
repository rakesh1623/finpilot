
import type { Metadata } from "next";

import {
    ReceiptReview,
} from "@/features/receipts/components/receipt-review";

export const metadata: Metadata = {
    title: "Receipt details",
};

interface PageProps {
    params: Promise<{
        id: string;
    }>;
}

export default async function Page({
    params,
}: PageProps) {
    const { id } = await params;

    return <ReceiptReview id={id} />;
}
