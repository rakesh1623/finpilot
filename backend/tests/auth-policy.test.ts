import { test } from "node:test";
import assert from "node:assert/strict";
import { parseSessionTtl, isValidSigningSecret, isBcryptPassword, isNewPassword, readSessionClaims, isActiveSession, readAuthToken, JWT_ISSUER, JWT_AUDIENCE } from "../src/modules/auth/auth-policy.js";

for (const [input, expected] of [["1s",1],["15m",900],["12h",43200],["1d",86400],["7d",604800]] as const) {
    test(`TTL ${input}`, () => assert.equal(parseSessionTtl(input), expected));
}
for (const input of ["0s","-1d","1.5h","1000","1ms","8d","1681h","999999999999999999999d"," 1d","1D",""]) {
    test(`invalid TTL ${JSON.stringify(input)}`, () => assert.throws(() => parseSessionTtl(input)));
}
test("signing secret validation", () => {
    assert.equal(isValidSigningSecret("x".repeat(32)), true);
    assert.equal(isValidSigningSecret("x".repeat(31)), false);
    assert.equal(isValidSigningSecret(" ".repeat(32)), false);
    assert.equal(isValidSigningSecret(" " + "x".repeat(32)), false);
});
for (const [value, valid, name] of [
    ["a".repeat(72),true,"72 ASCII bytes"],["a".repeat(73),false,"73 ASCII bytes"],
    ["é".repeat(36),true,"72 UTF-8 bytes"],["é".repeat(37),false,"74 UTF-8 bytes"],
    ["😀".repeat(18),true,"72 emoji bytes"],["😀".repeat(19),false,"76 emoji bytes"],
    ["",false,"empty password"],["a\ud800",false,"unpaired surrogate"],["oldpass",true,"legacy password"],
] as const) test(name, () => assert.equal(isBcryptPassword(value), valid));
test("new password length and whitespace", () => {
    assert.equal(isNewPassword("a".repeat(14)), false);
    assert.equal(isNewPassword("a".repeat(15)), true);
    assert.equal(isNewPassword("😀".repeat(15)), true);
    assert.equal(isNewPassword("😀".repeat(8)), false);
    assert.equal(isNewPassword(" ".repeat(15)), false);
    assert.equal(isNewPassword(" a long passphrase "), true);
});
const now = 1800000000;
const claims = { sub: "user-1", sid: "f7e0190e-bb7a-4e6a-99e8-2b15383f289e", iss: JWT_ISSUER, aud: JWT_AUDIENCE, iat: now-10, exp: now+60 } as const;
test("valid claims", () => assert.deepEqual(readSessionClaims(claims, now), claims));
for (const [name, changes] of Object.entries({
    "missing session":{sid:undefined}, "invalid session":{sid:"bad"}, "missing subject":{sub:undefined},
    "empty subject":{sub:" "}, "wrong issuer":{iss:"other"}, "wrong audience":{aud:"other"},
    "audience array":{aud:[JWT_AUDIENCE]}, "missing expiry":{exp:undefined}, "expired":{exp:now},
    "missing issued-at":{iat:undefined}, "future issued-at":{iat:now+1}, "fractional expiry":{exp:now+1.5},
    "excessive lifetime":{exp:now+604801}, "string expiry":{exp:String(now+60)},
})) test(name, () => assert.throws(() => readSessionClaims({...claims,...changes},now)));
const session = { id: claims.sid, userId: claims.sub, expiresAt: new Date(claims.exp*1000), revokedAt: null };
test("active session", () => assert.equal(isActiveSession(session,claims,now*1000),true));
test("missing session", () => assert.equal(isActiveSession(null,claims,now*1000),false));
test("revoked session", () => assert.equal(isActiveSession({...session,revokedAt:new Date()},claims,now*1000),false));
test("wrong owner", () => assert.equal(isActiveSession({...session,userId:"other"},claims,now*1000),false));
test("wrong session ID", () => assert.equal(isActiveSession({...session,id:"other"},claims,now*1000),false));
test("expiry mismatch", () => assert.equal(isActiveSession({...session,expiresAt:new Date((claims.exp+1)*1000)},claims,now*1000),false));
test("expired database session", () => assert.equal(isActiveSession(session,claims,claims.exp*1000),false));
test("bearer takes priority", () => assert.equal(readAuthToken("Bearer token","cookie"),"token"));
test("cookie fallback", () => assert.equal(readAuthToken(undefined,"cookie"),"cookie"));
test("no credential", () => assert.equal(readAuthToken(undefined,undefined),undefined));
test("malformed bearer cannot fall back", () => assert.throws(() => readAuthToken("Basic token","cookie")));
test("empty bearer rejected", () => assert.throws(() => readAuthToken("Bearer ","cookie")));
test("multiple bearer values rejected", () => assert.throws(() => readAuthToken("Bearer a b",undefined)));
test("oversized token rejected", () => assert.throws(() => readAuthToken("Bearer " + "a".repeat(4097),undefined)));
