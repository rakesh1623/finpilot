import { test } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import type { AddressInfo } from "node:net";
import { once } from "node:events";
import { createApiProtection } from "../src/middleware/api-protection.middleware.js";
import { errorHandler } from "../src/middleware/error.middleware.js";

// Synthetic identity and work only. No database, bcrypt, files or model calls.
async function harness(run: (h: { request: (path: string, init?: RequestInit) => Promise<Response>; advance: (ms: number) => void; entered: () => Promise<void>; finish: () => void }) => Promise<void>) {
    let now = 0;
    const p = createApiProtection(() => now);
    const app = express();
    app.set("trust proxy", false);
    app.use(p.ip,p.global);
    app.use(express.json({limit:"1mb"}));
    const ok = (_req: express.Request,res: express.Response) => res.json({success:true});
    app.post("/login",p.authIp,p.authEmail,p.authWork(ok));
    app.post("/register",p.authIp,p.authEmail,p.authWork(ok));
    app.use((req,_res,next)=>{ const id=req.get("x-test-user"); if(id) req.user={userId:id}; next(); });
    app.use(p.user);
    let entered!: () => void; const started = new Promise<void>(r=>{entered=r;});
    let finish!: () => void; const blocked = new Promise<void>(r=>{finish=r;});
    app.post("/chat",p.aiMinute,p.aiHour,p.aiWork(ok));
    app.post("/stream",p.aiMinute,p.aiHour,p.aiWork(async (_req,res)=>{entered();await blocked;if(!res.destroyed) res.json({success:true});}));
    app.post("/receipt",p.receiptMinute,p.receiptHour,p.receiptWork(ok));
    app.post("/import",p.importMinute,p.importHour,p.importWork(ok));
    app.post("/confirm",p.confirm,p.importWork(ok));
    app.get("/data",ok);
    app.get("/fail",p.aiWork(async()=>{throw new Error("synthetic work failure");}));
    app.use(errorHandler);
    const server=app.listen(0,"127.0.0.1");
    try {
        await once(server,"listening");
        const base=`http://127.0.0.1:${(server.address() as AddressInfo).port}`;
        await run({request:(path,init)=>fetch(base+path,{...init,signal:init?.signal??AbortSignal.timeout(10000)}),advance:ms=>{now+=ms;},entered:()=>started,finish});
    } finally {finish(); server.closeAllConnections(); await new Promise<void>(r=>server.close(()=>r()));}
}
const user=(id="A"):RequestInit=>({method:"POST",headers:{"x-test-user":id}});
const auth=(email:string):RequestInit=>({method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email})});
async function status(r:Response, expected:number) { assert.equal(r.status,expected); const body=await r.json(); if(expected===429){assert.ok(Number(r.headers.get("retry-after"))>0);assert.equal(r.headers.get("cache-control"),"no-store");assert.equal(body.success,false);assert.equal(body.retryAfter,Number(r.headers.get("retry-after")));} }
test("email quota is shared across login and registration and normalizes case/whitespace",async()=>harness(async h=>{for(let i=0;i<20;i++) await status(await h.request(i%2?"/login":"/register",auth(i%2?" A@EXAMPLE.INVALID ":"a@example.invalid")),200); await status(await h.request("/login",auth(" ".repeat(2000)+"a@example.invalid")),429); await status(await h.request("/login",auth("b@example.invalid")),200); h.advance(900000);await status(await h.request("/login",auth("a@example.invalid")),200);}));
test("authentication IP quota ignores spoofed forwarding headers",async()=>harness(async h=>{for(let i=0;i<40;i++)await status(await h.request("/login",auth(`user${i}@example.invalid`)),200);const init=auth("new@example.invalid");await status(await h.request("/register",{...init,headers:{...init.headers,"X-Forwarded-For":"192.0.2.99"}}),429);}));
test("authenticated user quota is independent of caller-controlled IP headers",async()=>harness(async h=>{for(let i=0;i<240;i++)await status(await h.request("/data",{headers:{"x-test-user":"A"}}),200);await status(await h.request("/data",{headers:{"x-test-user":"A","X-Forwarded-For":"192.0.2.99"}}),429);await status(await h.request("/data",{headers:{"x-test-user":"B"}}),200);}));
test("AI minute quota returns 429, not 401, and resets",async()=>harness(async h=>{for(let i=0;i<10;i++)await status(await h.request("/chat",user()),200);await status(await h.request("/stream",user()),429);await status(await h.request("/chat",user("B")),200);h.advance(60000);await status(await h.request("/chat",user()),200);}));
test("AI hour quota survives minute resets",async()=>harness(async h=>{for(let m=0;m<6;m++){for(let i=0;i<10;i++)await status(await h.request("/chat",user()),200);h.advance(60000);}await status(await h.request("/chat",user()),429);h.advance(3600000);await status(await h.request("/chat",user()),200);}));
test("receipt and import quotas are separate",async()=>harness(async h=>{for(let i=0;i<5;i++)await status(await h.request("/receipt",user()),200);await status(await h.request("/receipt",user()),429);for(let i=0;i<10;i++)await status(await h.request("/import",user()),200);await status(await h.request("/import",user()),429);await status(await h.request("/chat",user()),200);}));
test("confirmation has its own rate limit",async()=>harness(async h=>{for(let i=0;i<10;i++)await status(await h.request("/confirm",user()),200);await status(await h.request("/confirm",user()),429);}));
test("concurrent streaming and normal chat share a gate",async()=>harness(async h=>{const stream=h.request("/stream",user());await h.entered();await status(await h.request("/chat",user()),429);await status(await h.request("/chat",user("B")),200);h.finish();await status(await stream,200);await status(await h.request("/chat",user()),200);}));
test("disconnect does not release a running work lease prematurely",async()=>harness(async h=>{const controller=new AbortController();const stream=h.request("/stream",{...user(),signal:controller.signal});const rejected=assert.rejects(stream);await h.entered();controller.abort();await rejected;await status(await h.request("/chat",user()),429);h.finish();}));
test("work rejection releases the lease",async()=>harness(async h=>{await status(await h.request("/fail",{headers:{"x-test-user":"A"}}),500);await status(await h.request("/chat",user()),200);}));
test("unauthenticated user quota fails closed",async()=>harness(async h=>{await status(await h.request("/data"),401);}));
test("malformed and oversized JSON produce safe client errors",async()=>harness(async h=>{const headers={"Content-Type":"application/json"};await status(await h.request("/login",{method:"POST",headers,body:"{bad"}),400);await status(await h.request("/login",{method:"POST",headers,body:JSON.stringify({email:"x".repeat(1048576)})}),413);}));
test("general IP quota runs before JSON parsing and cannot be bypassed with X-Forwarded-For",async()=>harness(async h=>{for(let i=0;i<600;i++)await status(await h.request("/data",{headers:{"x-test-user":`fixture-${i}`}}),200);await status(await h.request("/login",{method:"POST",headers:{"Content-Type":"application/json","X-Forwarded-For":"192.0.2.55"},body:"{bad"}),429);h.advance(60000);await status(await h.request("/data",{headers:{"x-test-user":"A"}}),200);}));
