import type { Request, Response, NextFunction } from "express";
import { AppError } from "../utils/AppError.js";
import { AUTH_COOKIE_NAME } from "../utils/authCookie.js";
import { readAuthToken } from "../modules/auth/auth-policy.js";
import { authenticateSession } from "../modules/auth/auth.service.js";

export async function authenticate(req: Request, _res: Response, next: NextFunction) {
    let token: string | undefined;
    try { token = readAuthToken(req.get("authorization"), req.cookies?.[AUTH_COOKIE_NAME]); }
    catch { return next(new AppError(401, "Invalid authorization header")); }
    if (!token) return next(new AppError(401, "Authentication required"));
    try {
        const identity = await authenticateSession(token);
        // Optional stale-tab guard. The header is never the source of identity.
        const expectedUser = req.get("x-finpilot-user-id");
        if (expectedUser !== undefined && expectedUser !== identity.userId) {
            throw new AppError(401, "Session account changed. Please sign in again");
        }
        req.user = identity;
        next();
    } catch (error) { next(error); }
}
