import { test } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import type { AddressInfo } from "node:net";
import { once } from "node:events";
import { createApiProtection } from "../src/middleware/api-protection.middleware.js";
import { withMultipart } from "../src/middleware/multipart.middleware.js";
import { uploadTransactionFile } from "../src/middleware/upload.middleware.js";
import { uploadReceiptImage } from "../src/middleware/receipt-upload.middleware.js";
import { errorHandler } from "../src/middleware/error.middleware.js";
import { importExtension, receiptFilename, validateImportSignature, MAX_UPLOAD_BYTES } from "../src/utils/upload-policy.js";

function form(name="private-filename.csv", data: BlobPart="date,description,amount,type\n2026-12-01,synthetic,10,EXPENSE\n", mime="text/csv") {
    const f = new FormData(); f.append("file", new Blob([data], {type:mime}), name); return f;
}
async function harness(run: (h: { post: (path:string, body:BodyInit, user?:string, headers?:Record<string,string>)=>Promise<Response>; entered:Promise<void>; release:()=>void; parsed:()=>number })=>Promise<void>) {
    const app=express(), p=createApiProtection();
    let parsed=0;
    let start!:()=>void, release!:()=>void;
    const entered=new Promise<void>(r=>{start=r;}), wait=new Promise<void>(r=>{release=r;});
    app.use((req,_res,next)=>{const id=req.get("x-test-user");if(id)req.user={userId:id};next();});
    app.post("/upload",p.importWork(withMultipart((req,res,next)=>{parsed++;uploadTransactionFile(req,res,next);},(req,res)=>{
        const ext=importExtension(req.file!.originalname);validateImportSignature(ext,req.file!.buffer);res.json({filename:`statement${ext}`});
    })));
    app.post("/receipt",p.receiptWork(withMultipart(uploadReceiptImage,(req,res)=>{res.json({filename:receiptFilename(req.file!.buffer,req.file!.mimetype)});} )));
    app.post("/slow",p.importWork(withMultipart(async (req,res,next)=>{start();await wait;uploadTransactionFile(req,res,next);},(_req,res)=>{res.json({ok:true});})));
    app.post("/confirm",p.importWork((_req,res)=>{res.json({ok:true});}));
    app.use(errorHandler);
    const server=app.listen(0,"127.0.0.1");
    try {
        await once(server,"listening");
        const url=`http://127.0.0.1:${(server.address() as AddressInfo).port}`;
        await run({post:(path,body,user="A",headers={})=>fetch(url+path,{method:"POST",body,headers:{"x-test-user":user,...headers},signal:AbortSignal.timeout(10000)}),entered,release,parsed:()=>parsed});
    } finally {release();server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));}
}
async function expect(r:Response,status:number){assert.equal(r.status,status);return r.json();}
test("valid upload returns neutral filename",async()=>harness(async h=>{const result=await expect(await h.post("/upload",form()),200);assert.equal(result.filename,"statement.csv");}));
test("unsupported extension and spoofed signature rejected",async()=>harness(async h=>{await expect(await h.post("/upload",form("x.exe")),400);await expect(await h.post("/upload",form("x.pdf")),400);await expect(await h.post("/upload",form()),200);}));
test("non-multipart and unsupported content encoding rejected",async()=>harness(async h=>{await expect(await h.post("/upload","x"),415);await expect(await h.post("/upload",form(),"A",{"content-encoding":"gzip"}),415);assert.equal(h.parsed(),0);}));
test("missing file rejected",async()=>harness(async h=>{await expect(await h.post("/upload",new FormData()),400);}));
test("extra form field rejected",async()=>harness(async h=>{const f=form();f.append("userId","B");await expect(await h.post("/upload",f),400);await expect(await h.post("/upload",form()),200);}));
test("second file rejected",async()=>harness(async h=>{const f=form();f.append("file",new Blob(["x"]),"second.csv");await expect(await h.post("/upload",f),400);}));
test("oversized file rejected and lease released",async()=>harness(async h=>{await expect(await h.post("/upload",form("x.csv","x".repeat(MAX_UPLOAD_BYTES+1))),413);await expect(await h.post("/upload",form()),200);}));
test("malformed multipart error does not echo raw content",async()=>harness(async h=>{const result=await expect(await h.post("/upload","private-marker","A",{"content-type":"multipart/form-data; boundary=missing"}),400);assert.ok(!JSON.stringify(result).includes("private-marker"));await expect(await h.post("/upload",form()),200);}));
test("receipt signature must match declared MIME",async()=>harness(async h=>{await expect(await h.post("/receipt",form("x.png",new Uint8Array([0xff,0xd8,0xff]),"image/png")),400);const result=await expect(await h.post("/receipt",form("private.jpg",new Uint8Array([0xff,0xd8,0xff]),"image/jpeg")),200);assert.equal(result.filename,"receipt.jpg");}));
test("import gate held during multipart parsing; same-user upload and confirmation blocked",async()=>harness(async h=>{const pending=h.post("/slow",form());await h.entered;await expect(await h.post("/upload",form()),429);assert.equal(h.parsed(),0);await expect(await h.post("/confirm",""),429);await expect(await h.post("/upload",form(),"B"),200);h.release();await expect(await pending,200);await expect(await h.post("/upload",form()),200);}));

test("actual HTTP logger omits query, headers, body and raw error",async()=>{
    const {pinoHttp}=await import("pino-http");
    const {privacyHttpOptions}=await import("../src/utils/privacy-log.js");
    let logs="";
    const app=express();app.use(express.json());app.use(pinoHttp(privacyHttpOptions,{write:(line:string)=>{logs+=line;}}));
    app.post("/private",(_req,_res)=>{throw new Error("private-error-marker");});app.use(errorHandler);
    const server=app.listen(0,"127.0.0.1");
    try{await once(server,"listening");const url=`http://127.0.0.1:${(server.address() as AddressInfo).port}`;
        await expect(await fetch(url+"/private?search=private-query-marker",{method:"POST",headers:{"content-type":"application/json",authorization:"Bearer private-token-marker",cookie:"session=private-cookie-marker"},body:JSON.stringify({description:"private-body-marker"})}),500);
        assert.match(logs,/Request failed/);assert.match(logs,/500/);assert.ok(!logs.includes("private-"));
    }finally{server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));}
});
