
import { format, isValid } from "date-fns";

const currencyFormatters = new Map<string, Intl.NumberFormat>();
const MAX_CURRENCY_FORMATTERS = 32;

function currencyFormatter(currency: string): Intl.NumberFormat {
    const cached = currencyFormatters.get(currency);
    if (cached) return cached;
    const formatter = new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency,
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    });
    if (currencyFormatters.size >= MAX_CURRENCY_FORMATTERS) {
        const oldest = currencyFormatters.keys().next();
        if (!oldest.done) currencyFormatters.delete(oldest.value);
    }
    currencyFormatters.set(currency, formatter);
    return formatter;
}

const transactionDateFormatter = new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
});
const compactCurrencyFormatter = new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    notation: "compact",
    maximumFractionDigits: 1,
});

export function formatCurrency(
    amount: number | string,
    currency = "INR"
): string {
    const value = Number(amount);

    if (!Number.isFinite(value)) {
        return "—";
    }

    return currencyFormatter(currency).format(value);
}

export function formatPercentage(
    value: number | string
): string {
    const number = Number(value);

    if (!Number.isFinite(number)) {
        return "—";
    }

    return `${number.toFixed(2)}%`;
}

export function formatDate(
    date: string | Date,
    pattern = "dd MMM yyyy"
): string {
    const value = new Date(date);

    if (!isValid(value)) {
        return "Invalid date";
    }

    return format(value, pattern);
}

export function formatTransactionDate(
    date: string
): string {
    const value = new Date(date);

    if (!isValid(value)) {
        return "Invalid date";
    }

    return transactionDateFormatter.format(value);
}

export function formatCompactCurrency(
    amount: number | string
): string {
    const value = Number(amount);

    if (!Number.isFinite(value)) {
        return "—";
    }

    return compactCurrencyFormatter.format(value);
}
