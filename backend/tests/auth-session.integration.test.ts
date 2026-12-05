import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";

// Run only against an isolated migrated test database. Never run against production.
test("authentication HTTP and PostgreSQL integration", {
    skip: process.env.FINPILOT_RUN_DB_TESTS !== "1",
    timeout: 180000,
}, async t => {
    assert.equal(process.env.NODE_ENV, "test");
    assert.ok(process.env.DATABASE_URL && process.env.DATABASE_URL === process.env.FINPILOT_TEST_DATABASE_URL,
        "Set both database URLs to the same disposable test database");
    const secret = randomBytes(32).toString("hex");
    const origin = "http://localhost:3000";
    process.env.JWT_SECRET = secret;
    process.env.JWT_EXPIRES_IN = "1d";
    process.env.FRONTEND_URL = origin;
    process.env.OPENAI_API_KEY = "test-only-not-a-real-api-key";
    process.env.IMPORT_SOURCE_SECRET = randomBytes(32).toString("hex");
    process.env.IMPORT_INTEGRITY_SECRET = randomBytes(32).toString("hex");
    const { prisma } = await import("../src/lib/prisma.js");
    const { default: app } = await import("../src/app.js");
    const { verifySessionToken, issueSessionToken } = await import("../src/modules/auth/session-token.js");
    const { default: jwt } = await import("jsonwebtoken");
    const { default: bcrypt } = await import("bcrypt");
    const prefix = `auth-test-${randomUUID()}-`;
    const password = "synthetic long passphrase 123";
    const server = app.listen(0, "127.0.0.1");
    try {
        await once(server, "listening");
        const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1/auth`;
        type Result = { success: boolean; message?: string; data?: { user?: { id: string; email: string; passwordHash?: string }; token?: string } };
        async function request(path: string, options: { method?: string; body?: unknown; token?: string; cookie?: string; cookieMode?: boolean; requestOrigin?: string; authorization?: string } = {}) {
            const headers = new Headers({ Origin: options.requestOrigin ?? origin });
            if (options.body !== undefined) headers.set("Content-Type", "application/json");
            if (options.token) headers.set("Authorization", `Bearer ${options.token}`);
            if (options.authorization) headers.set("Authorization", options.authorization);
            if (options.cookie) headers.set("Cookie", options.cookie);
            if (options.cookieMode) headers.set("x-auth-mode", "cookie");
            const response = await fetch(base + path, {
                method: options.method ?? "GET", headers,
                ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
                signal: AbortSignal.timeout(30000),
            });
            return { status: response.status, headers: response.headers, body: await response.json() as Result };
        }
        const email = (label: string) => `${prefix}${label}@example.invalid`;
        const register = (label: string, cookieMode = false) => request("/register", { method: "POST", body: { name: "Synthetic user", email: email(label), password }, cookieMode });
        const login = (label: string, pwd = password) => request("/login", { method: "POST", body: { email: email(label), password: pwd } });
        const me = (token: string) => request("/me", { token });
        const logout = (token: string) => request("/logout", { method: "POST", token });
        const tokenOf = (r: Awaited<ReturnType<typeof request>>) => { assert.ok(r.body.data?.token); return r.body.data.token; };
        const idOf = (r: Awaited<ReturnType<typeof request>>) => { assert.ok(r.body.data?.user?.id); return r.body.data.user.id; };
        const cookieOf = (r: Awaited<ReturnType<typeof request>>) => { const value = r.headers.getSetCookie()[0]; assert.ok(value); return value.split(";")[0]!; };

        await t.test("registration creates an active session and safe response", async () => {
            const r = await register("register");
            assert.equal(r.status, 201); assert.equal(r.body.data?.user?.passwordHash, undefined);
            const claims = verifySessionToken(tokenOf(r), secret);
            const row = await prisma.authSession.findUniqueOrThrow({ where: { id: claims.sid } });
            assert.equal(row.userId, idOf(r)); assert.equal(row.expiresAt.getTime(), claims.exp * 1000); assert.equal(row.revokedAt, null);
            assert.equal((await me(tokenOf(r))).status, 200);
            assert.equal(r.headers.get("cache-control"), "no-store");
        });
        await t.test("cookie-only registration and protected cookie request", async () => {
            const r = await register("cookie", true); assert.equal(r.status, 201); assert.equal(r.body.data?.token, undefined);
            const setCookie = r.headers.getSetCookie()[0]!;
            assert.match(setCookie, /HttpOnly/i); assert.match(setCookie, /SameSite=Lax/i); assert.match(setCookie, /Path=\//i); assert.match(setCookie, /Max-Age=/i);
            assert.equal((await request("/me", { cookie: cookieOf(r) })).status, 200);
            const out = await request("/logout", { method: "POST", cookie: cookieOf(r) });
            assert.equal(out.status, 200); assert.equal((await request("/me", { cookie: cookieOf(r) })).status, 401);
        });
        await t.test("concurrent duplicate registration returns one success and one conflict", async () => {
            const results = await Promise.all([register("race"), register("race")]);
            assert.deepEqual(results.map(r => r.status).sort(), [201,409]);
            const u = await prisma.user.findUniqueOrThrow({ where: { email: email("race") } });
            assert.equal(await prisma.authSession.count({ where: { userId: u.id } }), 1);
        });
        await t.test("wrong password and unknown email return identical generic errors", async () => {
            await register("credentials");
            const wrong = await login("credentials", "wrong password"); const unknown = await login("missing");
            assert.equal(wrong.status, 401); assert.equal(unknown.status, 401); assert.equal(wrong.body.message, unknown.body.message);
        });
        await t.test("existing shorter password still logs in", async () => {
            await prisma.user.create({ data: { name: "Legacy fixture", email: email("legacy"), passwordHash: await bcrypt.hash("oldpass8",12) } });
            assert.equal((await login("legacy","oldpass8")).status,200);
        });
        await t.test("new short and oversized Unicode passwords rejected", async () => {
            for (const pwd of ["shortpass", "😀".repeat(19)]) {
                assert.equal((await request("/register", {method:"POST",body:{name:"Invalid fixture",email:email("invalid"),password:pwd}})).status,400);
            }
            assert.equal(await prisma.user.count({where:{email:email("invalid")}}),0);
        });
        await t.test("missing credentials and malformed bearer rejected", async () => {
            assert.equal((await request("/me")).status,401);
            const r=await register("malformed");
            assert.equal((await request("/me",{authorization:"Basic invalid",cookie:cookieOf(r)})).status,401);
        });
        await t.test("bearer precedence over cookie", async () => {
            const a=await register("precedence-a"), b=await register("precedence-b");
            const r=await request("/me",{token:tokenOf(a),cookie:cookieOf(b)});
            assert.equal(r.status,200); assert.equal(r.body.data?.user?.id,idOf(a));
        });
        await t.test("legacy and tampered JWT rejected", async () => {
            const r=await register("jwt"); const old=jwt.sign({sub:idOf(r)},secret,{expiresIn:"1d"});
            assert.equal((await me(old)).status,401);
            const parts=tokenOf(r).split("."); parts[2]=(parts[2]![0]==="A"?"B":"A")+parts[2]!.slice(1);
            assert.equal((await me(parts.join("."))).status,401);
        });
        await t.test("valid signature without matching session rejected", async () => {
            const r=await register("missing-session"); const token=issueSessionToken(idOf(r),secret,3600).token;
            assert.equal((await me(token)).status,401);
        });
        await t.test("database expiry mismatch and wrong session owner rejected", async () => {
            const a=await register("expiry"), b=await register("wrong-owner");
            const c=verifySessionToken(tokenOf(a),secret);
            await prisma.authSession.update({where:{id:c.sid},data:{expiresAt:new Date(0)}});
            assert.equal((await me(tokenOf(a))).status,401);
            const other=verifySessionToken(tokenOf(b),secret);
            const forged=jwt.sign({...other,sub:idOf(a)},secret,{algorithm:"HS256"});
            assert.equal((await me(forged)).status,401);
        });
        await t.test("logout revokes copied token but not independent device", async () => {
            const a=await register("devices"), b=await login("devices"); assert.equal(b.status,200);
            assert.equal((await logout(tokenOf(a))).status,200); assert.equal((await me(tokenOf(a))).status,401);
            assert.equal((await me(tokenOf(b))).status,200);
            const row=await prisma.authSession.findUniqueOrThrow({where:{id:verifySessionToken(tokenOf(a),secret).sid}});
            assert.ok(row.revokedAt);
        });
        await t.test("logout is idempotent and clears invalid cookies", async () => {
            const r=await register("idempotent"); assert.equal((await logout(tokenOf(r))).status,200); assert.equal((await logout(tokenOf(r))).status,200);
            const out=await request("/logout",{method:"POST",cookie:"finpilot_access_token=invalid"});
            assert.equal(out.status,200); assert.match(out.headers.getSetCookie()[0]!,/finpilot_access_token=/);
        });
        await t.test("logout-all revokes every current session of only that user", async () => {
            const a=await register("all"), b=await login("all"), other=await register("unrelated");
            assert.equal((await request("/logout-all",{method:"POST",token:tokenOf(a)})).status,200);
            assert.equal((await me(tokenOf(a))).status,401); assert.equal((await me(tokenOf(b))).status,401); assert.equal((await me(tokenOf(other))).status,200);
            assert.equal((await login("all")).status,200);
        });
        await t.test("deleted user cascades sessions and rejects old JWT", async () => {
            const r=await register("deleted"); const id=idOf(r);
            await prisma.user.delete({where:{id}});
            assert.equal(await prisma.authSession.count({where:{userId:id}}),0); assert.equal((await me(tokenOf(r))).status,401);
        });
        await t.test("CSRF rejects foreign origin without revoking session", async () => {
            const r=await register("csrf");
            assert.equal((await request("/logout",{method:"POST",cookie:cookieOf(r),requestOrigin:"https://untrusted.example.invalid"})).status,403);
            assert.equal((await me(tokenOf(r))).status,200);
        });
        await t.test("logout-all requires authentication", async () => {
            assert.equal((await request("/logout-all",{method:"POST"})).status,401);
        });
    } finally {
        try { await new Promise<void>((resolve,reject)=>server.close(error=>error?reject(error):resolve())); }
        finally {
            try { await prisma.user.deleteMany({where:{email:{startsWith:prefix}}}); }
            finally { await prisma.$disconnect(); }
        }
    }
});
