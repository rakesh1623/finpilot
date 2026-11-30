import type { Metadata } from "next";

import {
    FinancialCopilot,
} from "@/features/copilot/components/financial-copilot";

export const metadata: Metadata = {
    title: "Financial Copilot",

    description:
        "Analyze your finances with FinPilot AI.",
};

export default function CopilotPage() {
    return <FinancialCopilot />;
}