/** Exact two-decimal money arithmetic. Pass decimal strings or Prisma Decimal,
 * never JavaScript numbers. No global Decimal configuration is modified. */
export type MoneyValue = string | { toFixed(): string };

export function toPaise(value: MoneyValue): bigint {
    if (typeof value !== "string" && (typeof value !== "object" || value === null || typeof value.toFixed !== "function")) {
        throw new TypeError("Pass a decimal string or Decimal object, not a number");
    }
    const text = typeof value === "string" ? value : value.toFixed();
    const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(text);
    if (!match || match[0] !== text) {
        throw new RangeError("Expected an exact monetary value with at most two decimal places");
    }
    const [, sign, whole, fraction = ""] = match;
    const amount = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
    return sign === "-" ? -amount : amount;
}

export function formatPaise(value: bigint): string {
    const absolute = value < 0n ? -value : value;
    return `${value < 0n ? "-" : ""}${absolute / 100n}.${String(absolute % 100n).padStart(2, "0")}`;
}

export function money(value: MoneyValue): string {
    return formatPaise(toPaise(value));
}

export function sumMoney(values: Iterable<MoneyValue>): string {
    let sum = 0n;
    for (const value of values) sum += toPaise(value);
    return formatPaise(sum);
}

export function subtractMoney(left: MoneyValue, right: MoneyValue): string {
    return formatPaise(toPaise(left) - toPaise(right));
}

/** Round to nearest integer; ties away from zero (ROUND_HALF_UP). */
export function divideRounded(numerator: bigint, denominator: bigint): bigint {
    if (denominator <= 0n) throw new RangeError("Denominator must be positive");
    const absolute = numerator < 0n ? -numerator : numerator;
    const quotient = absolute / denominator;
    const rounded = quotient + (absolute % denominator * 2n >= denominator ? 1n : 0n);
    return numerator < 0n ? -rounded : rounded;
}

function percentageFromPaise(numerator: bigint, denominator: bigint): number | null {
    if (denominator === 0n) return null;
    if (denominator < 0n) throw new RangeError("Percentage denominator must be non-negative");
    const scaled = divideRounded(numerator * 10000n, denominator);
    // Preserve existing numeric percentage contracts; reject values that cannot
    // round-trip at two decimal places rather than silently losing precision.
    const formatted = formatPaise(scaled);
    const result = Number(formatted);
    if (!Number.isFinite(result) || result.toFixed(2) !== formatted) {
        throw new RangeError("Percentage exceeds safe numeric display precision");
    }
    return result;
}

export function percentage(numerator: MoneyValue, denominator: MoneyValue): number | null {
    return percentageFromPaise(toPaise(numerator), toPaise(denominator));
}

/** Change relative to the absolute previous value; 0 -> nonzero is undefined. */
export function percentageChange(previous: MoneyValue, current: MoneyValue): number | null {
    const base = toPaise(previous);
    const next = toPaise(current);
    if (base === 0n) return next === 0n ? 0 : null;
    return percentageFromPaise(next - base, base < 0n ? -base : base);
}

/** Round only the final average, not each term. Empty series has no average. */
export function averageMoney(values: Iterable<MoneyValue>): string | null {
    let sum = 0n;
    let count = 0n;
    for (const value of values) {
        sum += toPaise(value);
        count++;
    }
    return count === 0n ? null : formatPaise(divideRounded(sum, count));
}

/** Exact threshold comparison, independent of the rounded display percentage. */
export function isAtLeastPercent(numerator: MoneyValue, denominator: MoneyValue, threshold: number): boolean {
    const top = toPaise(numerator);
    const bottom = toPaise(denominator);
    if (bottom <= 0n || !Number.isSafeInteger(threshold) || threshold < 0) {
        throw new RangeError("Expected positive denominator and non-negative integer threshold");
    }
    return top * 100n >= bottom * BigInt(threshold);
}

export function budgetMetrics(spent: MoneyValue, monthlyLimit: MoneyValue) {
    const used = toPaise(spent);
    const limit = toPaise(monthlyLimit);
    if (used < 0n || limit <= 0n) throw new RangeError("Expected non-negative spending and positive budget limit");
    const status = used > limit ? "EXCEEDED" : used * 100n >= limit * 80n ? "WARNING" : "ON_TRACK";
    return {
        spent: formatPaise(used),
        remaining: formatPaise(limit - used),
        percentageUsed: percentageFromPaise(used, limit)!,
        status,
    } as const;
}
