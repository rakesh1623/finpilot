import { test } from "node:test";
import assert from "node:assert/strict";
import { FixedWindowLimiter, WorkGate, clientIpKey, parseTrustedProxies } from "../src/utils/api-protection.js";

function fixture(limit = 2, windowMs = 1000, maxKeys = 3) {
    let now = 0;
    return { limiter: new FixedWindowLimiter({ limit, windowMs, maxKeys }, () => now), advance: (ms: number) => { now += ms; } };
}
test("allows exactly the configured number of attempts", () => { const {limiter:l}=fixture(); assert.equal(l.take("a").allowed,true); assert.equal(l.take("a").allowed,true); assert.deepEqual(l.take("a"),{allowed:false,retryAfter:1}); });
test("different keys are independent", () => { const {limiter:l}=fixture(1); l.take("a"); assert.equal(l.take("a").allowed,false); assert.equal(l.take("b").allowed,true); });
test("expiry resets a key exactly at boundary", () => { const {limiter:l,advance}=fixture(1); l.take("a"); advance(999); assert.equal(l.take("a").allowed,false); advance(1); assert.equal(l.take("a").allowed,true); });
test("denials do not extend the window", () => { const {limiter:l,advance}=fixture(1,5000); l.take("a"); advance(1001); assert.deepEqual(l.take("a"),{allowed:false,retryAfter:4}); advance(3999); assert.equal(l.take("a").allowed,true); });
test("Retry-After rounds up to whole seconds", () => { const {limiter:l,advance}=fixture(1,2000); l.take("a"); advance(999); assert.deepEqual(l.take("a"),{allowed:false,retryAfter:2}); advance(1000); assert.deepEqual(l.take("a"),{allowed:false,retryAfter:1}); });
test("capacity does not evict live counters", () => { const {limiter:l}=fixture(1,60000,2); l.take("a"); l.take("b"); assert.deepEqual(l.take("c"),{allowed:false,retryAfter:10,saturated:true}); assert.equal(l.size,2); assert.equal(l.take("a").allowed,false); });
test("sweep reclaims expired keys", () => { const {limiter:l,advance}=fixture(1,1000,2); l.take("a"); l.take("b"); advance(10000); assert.equal(l.take("c").allowed,true); assert.equal(l.size,1); });
test("invalid window policies fail at construction", () => { for(const limit of [0,-1,1.5,Infinity,NaN]) assert.throws(()=>new FixedWindowLimiter({limit,windowMs:1000,maxKeys:1})); });
test("per-key concurrency is enforced", () => { const g=new WorkGate(4,1); const a=g.acquire("a"); assert.ok(a); assert.equal(g.acquire("a"),null); assert.ok(g.acquire("b")); a(); assert.ok(g.acquire("a")); });
test("global concurrency is enforced", () => { const g=new WorkGate(2,2); const a=g.acquire("a"); assert.ok(a); assert.ok(g.acquire("b")); assert.equal(g.acquire("c"),null); a(); assert.ok(g.acquire("c")); });
test("release is idempotent", () => { const g=new WorkGate(1,1); const a=g.acquire("a")!; a(); a(); const b=g.acquire("b"); assert.ok(b); assert.equal(g.acquire("c"),null); });
test("invalid concurrency policy fails", () => { assert.throws(()=>new WorkGate(0,1)); assert.throws(()=>new WorkGate(1,0)); });
test("IPv4 is preserved", () => assert.equal(clientIpKey("192.0.2.5"),"192.0.2.5"));
test("mapped IPv4 cannot create another bucket", () => { for(const ip of ["::ffff:192.0.2.5","0:0:0:0:0:ffff:c000:205","::FFFF:C000:0205"]) assert.equal(clientIpKey(ip),"192.0.2.5"); });
test("IPv6 compression and case normalize", () => assert.equal(clientIpKey("2001:DB8:ABCD:1::1"),clientIpKey("2001:0db8:abcd:0001:0000:0000:0000:0001")));
test("IPv6 privacy addresses share a /64 bucket", () => { assert.equal(clientIpKey("2001:db8:1:2::1"),clientIpKey("2001:db8:1:2:abcd:1234:abcd:1234")); assert.notEqual(clientIpKey("2001:db8:1:2::1"),clientIpKey("2001:db8:1:3::1")); });
test("missing and invalid IPs share a safe fallback", () => { for(const ip of [undefined,"", "not-an-ip", "192.0.2.1, 192.0.2.2"]) assert.equal(clientIpKey(ip),"unknown"); });
test("proxy trust is off by default", () => { assert.equal(parseTrustedProxies(undefined),false); assert.equal(parseTrustedProxies(" "),false); });
test("explicit proxy IPs and CIDRs are accepted", () => assert.deepEqual(parseTrustedProxies("127.0.0.1, 10.1.0.0/24, 2001:db8::/64"),["127.0.0.1","10.1.0.0/24","2001:db8::/64"]));
test("unsafe or invalid proxy settings fail closed", () => { for(const value of ["true","1","*","0.0.0.0/0","::/0","127.0.0.1/33","::1/129","10.0.0.1/abc","127.0.0.1,","localhost","::1%lo"]) assert.throws(()=>parseTrustedProxies(value)); });
