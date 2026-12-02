import { cn } from "@/lib/utils";
import { formatCurrency } from "@/lib/formatters";

interface MoneyDisplayProps {
    amount: string | number;
    currency?: string;
    type?: "INCOME" | "EXPENSE";
    showSign?: boolean;
    colorize?: boolean;
    className?: string;
}

export function MoneyDisplay({
    amount,
    currency = "INR",
    type,
    showSign = false,
    colorize = true,
    className,
}: MoneyDisplayProps) {
    const numericAmount = Number(amount);

    if (!Number.isFinite(numericAmount)) {
        return <span className={className}>—</span>;
    }

    const signedAmount = showSign && type
        ? type === "EXPENSE"
            ? -Math.abs(numericAmount)
            : Math.abs(numericAmount)
        : numericAmount;

    const prefix =
        showSign &&
            type === "INCOME" &&
            signedAmount > 0
            ? "+"
            : "";

    return (
        <span
            className={cn(
                "whitespace-nowrap font-medium tabular-nums",

                colorize &&
                type === "INCOME" &&
                "text-emerald-700 dark:text-emerald-400",

                colorize &&
                signedAmount < 0 &&
                !type &&
                "text-red-700 dark:text-red-400",

                className
            )}
        >
            {prefix}
            {formatCurrency(signedAmount, currency)}
        </span>
    );
}