
import type { Metadata } from "next";

import {
    ImportPreview,
} from "@/features/imports/components/import-preview";

export const metadata: Metadata = {
    title: "Import details",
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

    return <ImportPreview id={id} />;
}
