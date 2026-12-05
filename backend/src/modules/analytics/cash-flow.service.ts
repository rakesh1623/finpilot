
import { summarizeFinancialGroups } from "../../utils/financial-summary.js";
import { prisma } from "../../lib/prisma.js";

export async function getCashFlowSummary(
    userId: string,
    startDate: Date,
    endDate: Date
) {
    const groups = await prisma.transaction.groupBy({
        by: ["nature", "type"],

        where: {
            userId,
            currency: "INR",
            transactionDate: {
                gte: startDate,
                lt: endDate,
            },
        },

        _sum: {
            amount: true,
        },

        _count: {
            _all: true,
        },
    });

    const summary = summarizeFinancialGroups(groups);

    return {
        currency: "INR",
        inflow: summary.inflow,
        outflow: summary.outflow,
        netCashFlow: summary.netCashFlow,
        breakdown: summary.breakdown,
    };
}
