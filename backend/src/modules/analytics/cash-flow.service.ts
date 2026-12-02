
import { Prisma } from "../../../generated/prisma/index.js";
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

    let inflow = new Prisma.Decimal(0);
    let outflow = new Prisma.Decimal(0);

    const breakdown = groups.map((group) => {
        const amount =
            group._sum.amount ??
            new Prisma.Decimal(0);

        if (group.type === "INCOME") {
            inflow = inflow.plus(amount);
        } else {
            outflow = outflow.plus(amount);
        }

        return {
            nature: group.nature,
            type: group.type,
            amount: amount.toFixed(2),
            transactionCount: group._count._all,
        };
    });

    return {
        currency: "INR",
        inflow: inflow.toFixed(2),
        outflow: outflow.toFixed(2),
        netCashFlow: inflow.minus(outflow).toFixed(2),
        breakdown,
    };
}
