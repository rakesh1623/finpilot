import bcrypt from "bcrypt";
import { randomUUID } from "node:crypto";
import { Prisma } from "../../../generated/prisma/index.js";
import { prisma } from "../../lib/prisma.js";
import { env, jwtTtlSeconds } from "../../config/env.js";
import { AppError } from "../../utils/AppError.js";
import { isActiveSession, isBcryptPassword, isNewPassword } from "./auth-policy.js";
import { issueSessionToken, verifySessionToken } from "./session-token.js";

const SALT_ROUNDS = 12;
// A fixed valid cost-12 bcrypt hash of a random dummy password; not a user credential.
const DUMMY_HASH = "$2b$12$fkJYls0xIprHtVl5K2OH/.7rJKnjqwNFqB1XMkesjAbM5Bbw933Rq";
const publicUser = { id: true, name: true, email: true, createdAt: true } as const;

export async function registerUser(data: { name: string; email: string; password: string }) {
    if (!isNewPassword(data.password)) throw new AppError(400, "Password does not meet registration requirements");
    const passwordHash = await bcrypt.hash(data.password, SALT_ROUNDS);
    const userId = randomUUID();
    const session = issueSessionToken(userId, env.JWT_SECRET, jwtTtlSeconds);
    try {
        // Nested write: the user and initial session either both exist or neither exists.
        const user = await prisma.user.create({
            data: {
                id: userId, name: data.name, email: data.email, passwordHash,
                authSessions: { create: { id: session.id, expiresAt: session.expiresAt } },
            },
            select: publicUser,
        });
        return { user, token: session.token };
    } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
            throw new AppError(409, "Email is already registered");
        }
        throw error;
    }
}

export async function loginUser(data: { email: string; password: string }) {
    if (!isBcryptPassword(data.password)) throw new AppError(400, "Invalid password length");
    const user = await prisma.user.findUnique({ where: { email: data.email } });
    // Always perform a bcrypt comparison, including for an unknown email.
    const matches = await bcrypt.compare(data.password, user?.passwordHash ?? DUMMY_HASH);
    if (!user || !matches) throw new AppError(401, "Invalid email or password");
    const session = issueSessionToken(user.id, env.JWT_SECRET, jwtTtlSeconds);
    await prisma.authSession.create({ data: { id: session.id, userId: user.id, expiresAt: session.expiresAt } });
    return {
        user: { id: user.id, name: user.name, email: user.email, createdAt: user.createdAt },
        token: session.token,
    };
}

export async function authenticateSession(token: string) {
    let claims;
    try { claims = verifySessionToken(token, env.JWT_SECRET); }
    catch { throw new AppError(401, "Invalid or expired session"); }
    // Database failures are not invalid credentials; allow the error handler to return 5xx.
    const session = await prisma.authSession.findUnique({ where: { id: claims.sid } });
    if (!isActiveSession(session, claims, Date.now())) throw new AppError(401, "Invalid or expired session");
    return { userId: claims.sub };
}

export async function revokeSessionToken(token: string) {
    let claims;
    try { claims = verifySessionToken(token, env.JWT_SECRET); }
    catch { return; } // Missing, expired or invalid sessions are already unusable.
    await prisma.authSession.updateMany({
        where: { id: claims.sid, userId: claims.sub, revokedAt: null },
        data: { revokedAt: new Date() },
    });
}

export async function revokeAllSessions(userId: string) {
    await prisma.authSession.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
}

export async function getUserById(userId: string) {
    const user = await prisma.user.findUnique({ where: { id: userId }, select: publicUser });
    if (!user) throw new AppError(401, "Invalid or expired session");
    return user;
}
