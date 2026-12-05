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
        req.user = await authenticateSession(token);
        next();
    } catch (error) { next(error); }
}
