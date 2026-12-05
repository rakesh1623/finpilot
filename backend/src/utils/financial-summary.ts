import { formatPaise, toPaise, type MoneyValue } from "./financial-math.js";

type Direction = "INCOME" | "EXPENSE";

type FinancialGroup<N extends string> = {
    nature: N;
    type: Direction;
    _sum: { amount: MoneyValue | null };
    _count: { _all: number };
};

export function compareMoney(left: MoneyValue, right: MoneyValue): number {
    const a = toPaise(left);
    const b = toPaise(right);
    return a < b ? -1 : a > b ? 1 : 0;
}

export function compareAbsoluteMoney(left: MoneyValue, right: MoneyValue): number {
    const a = toPaise(left);
    const b = toPaise(right);
    const x = a < 0n ? -a : a;
    const y = b < 0n ? -b : b;
    return x < y ? -1 : x > y ? 1 : 0;
}

/** Input groups must already be scoped to one user, currency and period. */
export function summarizeFinancialGroups<N extends string>(groups: readonly FinancialGroup<N>[]) {
    let inflow = 0n;
    let outflow = 0n;
    let regularIncome = 0n;
    let regularExpenses = 0n;
    let transactionCount = 0;

    const breakdown = groups.map(group => {
        const amount = toPaise(group._sum.amount ?? "0.00");
        if (group.type === "INCOME") {
            inflow += amount;
            if (group.nature === "REGULAR") regularIncome += amount;
        } else {
            outflow += amount;
            if (group.nature === "REGULAR") regularExpenses += amount;
        }
        transactionCount += group._count._all;
        return {
            nature: group.nature,
            type: group.type,
            amount: formatPaise(amount),
            transactionCount: group._count._all,
        };
    });

    return {
        inflow: formatPaise(inflow),
        outflow: formatPaise(outflow),
        netCashFlow: formatPaise(inflow - outflow),
        regularIncome: formatPaise(regularIncome),
        regularExpenses: formatPaise(regularExpenses),
        transactionCount,
        breakdown,
    };
}
