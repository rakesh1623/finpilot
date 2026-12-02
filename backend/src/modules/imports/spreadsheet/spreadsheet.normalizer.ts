
import { SSF } from "xlsx";

import type {
    SpreadsheetCell,
} from "./spreadsheet.types.js";

function createIsoDate(
    year: number,
    month: number,
    day: number
): string {
    if (year < 1900 || year > 2099) {
        return "";
    }

    const date = new Date(
        Date.UTC(year, month - 1, day)
    );

    if (
        date.getUTCFullYear() !== year ||
        date.getUTCMonth() !== month - 1 ||
        date.getUTCDate() !== day
    ) {
        return "";
    }

    return date.toISOString().slice(0, 10);
}

const MONTHS: Record<string, number> = {
    jan: 1,
    feb: 2,
    mar: 3,
    apr: 4,
    may: 5,
    jun: 6,
    jul: 7,
    aug: 8,
    sep: 9,
    oct: 10,
    nov: 11,
    dec: 12,
};

export function normalizeDate(
    value: SpreadsheetCell,
    isExcel = false,
    date1904 = false
): string {
    // Excel serial dates.
    if (
        typeof value === "number" &&
        isExcel
    ) {
        if (
            !Number.isFinite(value) ||
            value <= 0 ||
            value > 100000
        ) {
            return "";
        }

        const parsed = SSF.parse_date_code(
            value,
            { date1904 }
        );

        if (!parsed) return "";

        return createIsoDate(
            parsed.y,
            parsed.m,
            parsed.d
        );
    }

    const text = String(value ?? "").trim();

    // YYYY-MM-DD
    const iso = text.match(
        /^(\d{4})-(\d{2})-(\d{2})$/
    );

    if (iso) {
        return createIsoDate(
            Number(iso[1]),
            Number(iso[2]),
            Number(iso[3])
        );
    }

    // DD/MM/YYYY, DD/MM/YY, DD-MM-YYYY
    const dayFirst = text.match(
        /^(\d{1,2})([/-])(\d{1,2})\2(\d{2}|\d{4})$/
    );

    if (dayFirst) {
        let year = Number(dayFirst[4]);

        if (year < 100) {
            year += 2000;
        }

        return createIsoDate(
            year,
            Number(dayFirst[3]),
            Number(dayFirst[1])
        );
    }

    // DD-MMM-YYYY, e.g. 25-Nov-2026
    const namedMonth = text.match(
        /^(\d{1,2})[- ]([A-Za-z]{3})[- ](\d{4})$/
    );

    if (namedMonth) {
        const month =
            MONTHS[namedMonth[2].toLowerCase()];

        if (!month) return "";

        return createIsoDate(
            Number(namedMonth[3]),
            month,
            Number(namedMonth[1])
        );
    }

    return "";
}

export function normalizeAmount(
    value: SpreadsheetCell
): string {
    const text = String(value ?? "")
        .trim()
        .replace(/^(?:₹|INR\s*)/i, "")
        .trim();

    if (!text) return "";

    // Supports plain, Indian and Western grouping.
    const pattern =
        /^(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})+,\d{3})(?:\.\d{1,2})?$/;

    if (!pattern.test(text)) {
        return "";
    }

    const [integer, decimal = ""] = text
        .replaceAll(",", "")
        .split(".");

    const whole = integer.replace(
        /^0+(?=\d)/,
        ""
    );

    if (whole.length > 12) {
        return "";
    }

    return `${whole}.${decimal.padEnd(2, "0")}`;
}

export function isEmptyAmount(
    value: SpreadsheetCell
): boolean {
    const text = String(value ?? "").trim();

    if (
        text === "" ||
        text === "-" ||
        text === "—"
    ) {
        return true;
    }

    return normalizeAmount(value) === "0.00";
}

export function normalizeTransactionType(
    value: SpreadsheetCell
): string {
    const type = String(value ?? "")
        .trim()
        .toUpperCase();

    if (
        [
            "INCOME",
            "CREDIT",
            "CR",
            "DEPOSIT",
        ].includes(type)
    ) {
        return "INCOME";
    }

    if (
        [
            "EXPENSE",
            "DEBIT",
            "DR",
            "WITHDRAWAL",
        ].includes(type)
    ) {
        return "EXPENSE";
    }

    return "";
}

export function normalizeDescription(
    value: SpreadsheetCell
): string {
    return String(value ?? "")
        .trim()
        .replace(/\s+/g, " ");
}
