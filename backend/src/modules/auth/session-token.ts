import { randomUUID } from "node:crypto";
import jwt from "jsonwebtoken";
import { JWT_ISSUER, JWT_AUDIENCE, MAX_SESSION_SECONDS, readSessionClaims } from "./auth-policy.js";

export function issueSessionToken(userId: string, secret: string, ttlSeconds: number, now = Math.floor(Date.now() / 1000)) {
    if (!Number.isSafeInteger(ttlSeconds) || ttlSeconds < 1 || ttlSeconds > MAX_SESSION_SECONDS) {
        throw new Error("Invalid session lifetime");
    }
    const id = randomUUID();
    const exp = now + ttlSeconds;
    const token = jwt.sign({ sub: userId, sid: id, iat: now, exp }, secret, {
        algorithm: "HS256", issuer: JWT_ISSUER, audience: JWT_AUDIENCE,
    });
    return { id, expiresAt: new Date(exp * 1000), token };
}

export function verifySessionToken(token: string, secret: string, now = Math.floor(Date.now() / 1000)) {
    const decoded = jwt.verify(token, secret, {
        algorithms: ["HS256"], issuer: JWT_ISSUER, audience: JWT_AUDIENCE, clockTimestamp: now,
    });
    return readSessionClaims(decoded, now);
}
