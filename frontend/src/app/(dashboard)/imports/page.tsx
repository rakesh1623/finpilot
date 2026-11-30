
import type { Metadata } from "next";

import {
    ImportsPage,
} from "@/features/imports/components/imports-page";

export const metadata: Metadata = {
    title: "Import transactions",
};

export default function Page() {
    return <ImportsPage />;
}
