import { createHash } from "node:crypto";

/** Candidate matching only: never use this key as a unique constraint. */
export interface DuplicateSource {
    sourceAccountId: string | null;
    sourceFingerprint?: string | null;
    sourceMetadata?: unknown;
}

export interface DuplicateCandidate extends DuplicateSource {
    id: string;
}

export interface FallbackIdentity {
    financialKey: string;
    narrationKey: string | null;
}

function object(value: unknown): Record<string, unknown> | null {
    return value !== null && typeof value === "object" && !Array.isArray(value)
        ? value as Record<string, unknown> : null;
}

// Exact paise arithmetic. Accept plain decimals and correctly grouped Indian/Western amounts.
function paise(value: unknown): bigint | null {
    if (typeof value !== "string") return null;
    const text = value.trim();
    if (!/^-?(?:\d{1,14}|\d{1,3}(?:,\d{3}){1,4}|\d{1,2}(?:,\d{2}){1,5},\d{3})(?:\.\d{1,2})?$/.test(text)) return null;
    const negative = text.startsWith("-");
    const [whole, fraction = ""] = text.replace(/[-,]/g, "").split(".");
    const result = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
    return negative ? -result : result;
}

function hash(parts: string[]): string {
    return createHash("sha256").update(JSON.stringify(parts), "utf8").digest("hex");
}

export function getFallbackIdentity(source: DuplicateSource): FallbackIdentity | null {
    const metadata = object(source.sourceMetadata);
    if (!source.sourceAccountId || !metadata) return null;
    const date = metadata.originalDate;
    const type = metadata.originalType;
    const currency = metadata.currency;
    if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
        !["INCOME", "EXPENSE"].includes(String(type)) || currency !== "INR") return null;
    const parsedDate = new Date(`${date}T00:00:00.000Z`);
    if (Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== date) return null;
    const amount = paise(metadata.originalAmount);
    const balance = paise(metadata.balance);
    if (amount === null || amount <= 0n || balance === null) return null;
    const financialKey = hash([
        "finpilot-fallback-financial-v1", source.sourceAccountId, date,
        amount.toString(), String(type), currency, balance.toString(),
    ]);
    // PDF wrapping and Excel whitespace differ. Narration is evidence, not a uniqueness rule.
    const narration = typeof metadata.originalNarration === "string"
        ? metadata.originalNarration.normalize("NFKC").toUpperCase().replace(/\s+/gu, "") : "";
    return { financialKey, narrationKey: narration ? hash(["finpilot-fallback-narration-v1", financialKey, narration]) : null };
}

export type FallbackIndex = Map<string, { candidate: DuplicateCandidate; identity: FallbackIdentity }[]>;

export function buildFallbackIndex(candidates: readonly DuplicateCandidate[]): FallbackIndex {
    const index: FallbackIndex = new Map();
    for (const candidate of candidates) {
        const identity = getFallbackIdentity(candidate);
        if (!identity) continue;
        const entries = index.get(identity.financialKey) ?? [];
        entries.push({ candidate, identity });
        index.set(identity.financialKey, entries);
    }
    return index;
}

export function findFallbackMatches(source: DuplicateSource, index: FallbackIndex, selfId?: string) {
    const identity = getFallbackIdentity(source);
    if (!identity) return [];
    return (index.get(identity.financialKey) ?? [])
        .filter(({ candidate }) => candidate.id !== selfId &&
            // If both identities are strong, the existing strong fingerprint rules govern.
            !(source.sourceFingerprint && candidate.sourceFingerprint))
        .map(({ candidate, identity: other }) => ({
            id: candidate.id,
            narrationMatches: identity.narrationKey !== null && identity.narrationKey === other.narrationKey,
        }));
}

/** Stored inside sealed rawData, not copied to confirmed Transaction.sourceMetadata. */
export function encodeFallbackCandidates(ids: readonly string[]): string {
    return JSON.stringify([...new Set(ids)].sort());
}

export function readFallbackCandidates(rawData: unknown): Set<string> {
    const encoded = object(rawData)?.fallbackCandidateIds;
    if (typeof encoded !== "string") return new Set(); // pre-14.1.3 sealed batches
    try {
        const ids: unknown = JSON.parse(encoded);
        return Array.isArray(ids) && ids.every(id => typeof id === "string") ? new Set(ids) : new Set();
    } catch {
        return new Set();
    }
}

export function hasNewFallbackCandidate(rawData: unknown, matches: readonly { id: string }[]): boolean {
    const previous = readFallbackCandidates(rawData);
    return matches.some(match => !previous.has(match.id));
}
