import { Request, Response } from "express";

import {
    registerUser,
    loginUser,
    getUserById,
    revokeSessionToken,
    revokeAllSessions,
} from "./auth.service.js";
import { loginSchema, registerSchema } from "./auth.validation.js";
import { readAuthToken } from "./auth-policy.js";
import { AppError } from "../../utils/AppError.js";
import { env } from "../../config/env.js";
import { verifySessionToken } from "./session-token.js";

import {
    setAuthCookie,
    clearAuthCookie,
    AUTH_COOKIE_NAME,
} from "../../utils/authCookie.js";

export async function register(
    req: Request,
    res: Response
) {
    const validatedData = registerSchema.parse(req.body);

    const result = await registerUser(validatedData);
    setAuthCookie(res, result.token);
    return res.status(201).json({
        success: true,
        message: "Account created successfully",
        data: getAuthResponse(req, result),
    });
}

export async function login(
    req: Request,
    res: Response
) {
    const validatedData = loginSchema.parse(req.body);

    const result = await loginUser(validatedData);
    setAuthCookie(res, result.token);
    return res.status(200).json({
        success: true,
        message: "Login successful",
        data: getAuthResponse(req, result),
    });
}

export async function getMe(
    req: Request,
    res: Response
) {
    if (!req.user) {
        return res.status(401).json({
            success: false,
            message: "Authentication required",
        });
    }

    const user = await getUserById(req.user.userId);

    return res.status(200).json({
        success: true,
        data: { user },
    });
}
function getAuthResponse(
    req: Request,
    result: {
        user: unknown;
        token: string;
    }
) {
    const cookieOnly =
        req.get("x-auth-mode") === "cookie";

    return cookieOnly
        ? { user: result.user }
        : result;
}

export async function logout(req: Request, res: Response) {
    // Revoke every valid session presented in this request (normally just one).
    // Invalid credentials must not prevent a browser from clearing a stale cookie.
    const tokens = new Set<string>();
    try {
        const bearer = readAuthToken(req.get("authorization"), undefined);
        if (bearer) tokens.add(bearer);
    } catch { /* invalid header */ }
    const cookie = readAuthToken(undefined, req.cookies?.[AUTH_COOKIE_NAME]);
    if (cookie) tokens.add(cookie);
    const expectedUser = req.get("x-finpilot-user-id");
    if (expectedUser !== undefined) {
        for (const token of tokens) {
            let owner: string;
            try { owner = verifySessionToken(token, env.JWT_SECRET).sub; }
            catch { continue; } // Invalid/expired tokens are already unusable.
            if (owner !== expectedUser) {
                throw new AppError(401, "Session account changed. Please sign in again");
            }
        }
    }
    for (const token of tokens) await revokeSessionToken(token);
    // Do not claim success if database revocation failed.
    clearAuthCookie(res);
    return res.status(200).json({ success: true, message: "Logged out successfully" });
}

export async function logoutAll(req: Request, res: Response) {
    if (!req.user) throw new AppError(401, "Authentication required");
    await revokeAllSessions(req.user.userId);
    clearAuthCookie(res);
    return res.status(200).json({ success: true, message: "All sessions logged out successfully" });
}
