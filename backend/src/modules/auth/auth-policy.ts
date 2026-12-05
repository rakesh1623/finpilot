import { Buffer } from "node:buffer";

export const JWT_ISSUER = "finpilot-api";
export const JWT_AUDIENCE = "finpilot-client";
export const MAX_SESSION_SECONDS = 7 * 24 * 60 * 60;
export const MIN_NEW_PASSWORD_LENGTH = 15;
export const MAX_PASSWORD_BYTES = 72;

// Require explicit units: jsonwebtoken interprets bare strings as milliseconds.
export function parseSessionTtl(value: string): number {
    const match = /^([1-9]\d*)(s|m|h|d)$/.exec(value);
    if (!match) throw new Error("JWT_EXPIRES_IN must use explicit units (s, m, h, d)");
    const factors = { s: 1, m: 60, h: 3600, d: 86400 } as const;
    const seconds = Number(match[1]) * factors[match[2] as keyof typeof factors];
    if (!Number.isSafeInteger(seconds) || seconds < 1 || seconds > MAX_SESSION_SECONDS) {
        throw new Error("JWT_EXPIRES_IN must be between 1s and 7d");
    }
    return seconds;
}

export function isValidSigningSecret(value: string): boolean {
    return value.length >= 32 && value.trim() === value && /\S/.test(value);
}

export function isBcryptPassword(value: string): boolean {
    // Reject unpaired UTF-16 surrogates, which otherwise encode as replacement characters.
    return value.length > 0 && !/[\uD800-\uDFFF]/u.test(value)
        && Buffer.byteLength(value, "utf8") <= MAX_PASSWORD_BYTES;
}

export function isNewPassword(value: string): boolean {
    return isBcryptPassword(value) && Array.from(value).length >= MIN_NEW_PASSWORD_LENGTH
        && /\S/u.test(value);
}

export interface SessionClaims {
    sub: string;
    sid: string;
    iss: typeof JWT_ISSUER;
    aud: typeof JWT_AUDIENCE;
    iat: number;
    exp: number;
}

export function readSessionClaims(value: unknown, now: number): SessionClaims {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid claims");
    const c = value as Record<string, unknown>;
    if (typeof c.sub !== "string" || !c.sub.trim() || c.sub.length > 128
        || typeof c.sid !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(c.sid)
        || c.iss !== JWT_ISSUER || c.aud !== JWT_AUDIENCE
        || typeof c.iat !== "number" || !Number.isSafeInteger(c.iat) || c.iat <= 0 || c.iat > now
        || typeof c.exp !== "number" || !Number.isSafeInteger(c.exp) || c.exp <= now
        || c.exp <= c.iat || c.exp - c.iat > MAX_SESSION_SECONDS) {
        throw new Error("Invalid session claims");
    }
    return { sub: c.sub, sid: c.sid, iss: JWT_ISSUER, aud: JWT_AUDIENCE, iat: c.iat, exp: c.exp };
}

export function isActiveSession(session: {
    id: string; userId: string; expiresAt: Date; revokedAt: Date | null;
} | null, claims: SessionClaims, nowMs: number): boolean {
    return session !== null && session.id === claims.sid && session.userId === claims.sub
        && session.revokedAt === null && session.expiresAt.getTime() === claims.exp * 1000
        && session.expiresAt.getTime() > nowMs;
}

export function readAuthToken(authorization: string | undefined, cookie: unknown): string | undefined {
    if (authorization !== undefined) {
        if (!authorization.startsWith("Bearer ")) throw new Error("Invalid authorization header");
        const token = authorization.slice(7).trim();
        if (!token || token.length > 4096 || /\s/.test(token)) throw new Error("Invalid authorization header");
        return token;
    }
    return typeof cookie === "string" && cookie.length > 0 && cookie.length <= 4096 ? cookie : undefined;
}
