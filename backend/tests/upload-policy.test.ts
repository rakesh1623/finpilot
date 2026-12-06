import { test } from "node:test";
import assert from "node:assert/strict";
import { deflateRawSync } from "node:zlib";
import { AppError } from "../src/utils/AppError.js";
import { MAX_UPLOAD_BYTES, importExtension, receiptFormat, receiptFilename, validateImportSignature, validateXlsxArchive } from "../src/utils/upload-policy.js";

// Small synthetic ZIP writer; no third-party parser or actual financial data.
export type Entry = { name: string; text: string; stored?: boolean; descriptor?: boolean; size?: number; flags?: number; localName?: string; crc?: number; trailing?: boolean };
function crc32(b: Buffer) {
    let c = 0xffffffff;
    for (const v of b) { c ^= v; for (let i=0;i<8;i++) c = (c >>> 1) ^ ((c & 1) ? 0xedb88320 : 0); }
    return (c ^ 0xffffffff) >>> 0;
}
function zip(entries: Entry[]) {
    const locals: Buffer[] = [], centrals: Buffer[] = [];
    let offset = 0;
    for (const e of entries) {
        const name = Buffer.from(e.name), localName = Buffer.from(e.localName ?? e.name), raw = Buffer.from(e.text);
        const compressed = e.stored ? raw : deflateRawSync(raw);
        const data = e.trailing ? Buffer.concat([compressed,Buffer.from("extra")]) : compressed, size = e.size ?? raw.length, crc = e.crc ?? crc32(raw), flags = e.flags ?? (e.descriptor ? 8 : 0), method = e.stored ? 0 : 8;
        const l = Buffer.alloc(30); l.writeUInt32LE(0x04034b50); l.writeUInt16LE(20,4); l.writeUInt16LE(flags,6); l.writeUInt16LE(method,8); l.writeUInt16LE(localName.length,26);
        if (!e.descriptor) { l.writeUInt32LE(crc,14); l.writeUInt32LE(data.length,18); l.writeUInt32LE(size,22); }
        const d = Buffer.alloc(e.descriptor ? 16 : 0);
        if (e.descriptor) { d.writeUInt32LE(0x08074b50); d.writeUInt32LE(crc,4); d.writeUInt32LE(data.length,8); d.writeUInt32LE(size,12); }
        const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50); c.writeUInt16LE(20,4); c.writeUInt16LE(20,6); c.writeUInt16LE(flags,8); c.writeUInt16LE(method,10); c.writeUInt32LE(crc,16); c.writeUInt32LE(data.length,20); c.writeUInt32LE(size,24); c.writeUInt16LE(name.length,28); c.writeUInt32LE(offset,42);
        locals.push(l,localName,data,d); centrals.push(c,name); offset += l.length+localName.length+data.length+d.length;
    }
    const central = Buffer.concat(centrals), end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50); end.writeUInt16LE(entries.length,8); end.writeUInt16LE(entries.length,10); end.writeUInt32LE(central.length,12); end.writeUInt32LE(offset,16);
    return Buffer.concat([...locals,central,end]);
}
const base: Entry[] = [{name:"[Content_Types].xml",text:"<Types/>"},{name:"_rels/.rels",text:"<Relationships/>"},{name:"xl/workbook.xml",text:"<workbook/>"}];
const check = (fn:()=>unknown,status=400) => assert.throws(fn, (err:unknown)=>err instanceof AppError && err.statusCode===status);
const xlsx = (...extra:Entry[]) => zip([...base,...extra]);
test("supported case-insensitive extensions",()=>assert.equal(importExtension("a.XLSX"),".xlsx"));
test("unsupported extension rejected",()=>check(()=>importExtension("a.exe")));
test("empty upload rejected",()=>check(()=>validateImportSignature(".csv",Buffer.alloc(0))));
test("oversized upload rejected",()=>check(()=>validateImportSignature(".csv",Buffer.alloc(MAX_UPLOAD_BYTES+1)),413));
test("UTF-8 CSV with BOM and Unicode accepted",()=>validateImportSignature(".csv",Buffer.from("\ufeffdate,description\r\n2026-12-01,₹\n")));
test("invalid UTF-8 CSV rejected",()=>check(()=>validateImportSignature(".csv",Buffer.from([0xff,0xfe,0x01]))));
test("NUL in CSV rejected",()=>check(()=>validateImportSignature(".csv",Buffer.from("a,\0b"))));
test("renamed PDF rejected as CSV",()=>check(()=>validateImportSignature(".csv",Buffer.from("%PDF-1.7"))));
test("PDF signature checked",()=>{validateImportSignature(".pdf",Buffer.from("%PDF-1.7"));check(()=>validateImportSignature(".pdf",Buffer.from("date,amount")));});
test("OLE signature checked",()=>{validateImportSignature(".xls",Buffer.from("d0cf11e0a1b11ae1","hex"));check(()=>validateImportSignature(".xls",Buffer.from("PK\x03\x04")));});
test("JPEG PNG and WebP signatures",()=>{assert.equal(receiptFormat(Buffer.from("ffd8ff","hex")),"jpeg");assert.equal(receiptFormat(Buffer.from("89504e470d0a1a0a","hex")),"png");assert.equal(receiptFormat(Buffer.from("RIFF1234WEBP")),"webp");});
test("receipt MIME mismatch rejected",()=>check(()=>receiptFilename(Buffer.from("ffd8ff","hex"),"image/png")));
test("receipt filename is generic",()=>assert.equal(receiptFilename(Buffer.from("ffd8ff","hex"),"image/jpeg"),"receipt.jpg"));
test("unsupported image signature rejected",()=>check(()=>receiptFormat(Buffer.from("GIF89a"))));
test("ordinary compressed OOXML container accepted",()=>validateXlsxArchive(xlsx({name:"xl/worksheets/sheet1.xml",text:"<worksheet/>"})));
test("stored entries and data descriptors accepted",()=>validateXlsxArchive(xlsx({name:"xl/worksheets/sheet1.xml",text:"<worksheet/>",stored:true},{name:"xl/styles.xml",text:"<styles/>",descriptor:true})));
test("missing OOXML core parts rejected",()=>check(()=>validateXlsxArchive(zip([base[0]]))));
test("duplicate paths rejected case-insensitively",()=>check(()=>validateXlsxArchive(xlsx({name:"XL/WORKBOOK.XML",text:"<workbook/>"}))));
test("traversal paths rejected",()=>check(()=>validateXlsxArchive(xlsx({name:"../escape.xml",text:"<x/>"}))));
test("encrypted entries rejected",()=>check(()=>validateXlsxArchive(xlsx({name:"xl/a.xml",text:"<x/>",flags:1}))));
test("conflicting local and central names rejected",()=>check(()=>validateXlsxArchive(xlsx({name:"xl/a.xml",localName:"xl/b.xml",text:"<x/>"}))));
test("invalid CRC rejected",()=>check(()=>validateXlsxArchive(xlsx({name:"xl/a.xml",text:"<x/>",crc:123}))));
test("actual inflated output cannot exceed declared size",()=>check(()=>validateXlsxArchive(xlsx({name:"xl/a.xml",text:"x".repeat(10000),size:4}))));
test("declared oversized entry rejected before inflation",()=>check(()=>validateXlsxArchive(xlsx({name:"xl/a.xml",text:"x",size:8*1024*1024+1})),413));
test("aggregate expansion budget enforced",()=>check(()=>validateXlsxArchive(xlsx(...Array.from({length:4},(_,i)=>({name:`xl/${i}.xml`,text:"x".repeat(7*1024*1024)})))),413));
test("archive entry count bounded",()=>check(()=>validateXlsxArchive(xlsx(...Array.from({length:126},(_,i)=>({name:`xl/${i}.xml`,text:"<x/>"})))),413));
test("macro and embedded parts rejected",()=>{for(const name of ["xl/vbaProject.bin","xl/embeddings/a.bin","xl/activeX/a.xml"])check(()=>validateXlsxArchive(xlsx({name,text:"x"})));});
test("XML DTD and entity declarations rejected",()=>check(()=>validateXlsxArchive(xlsx({name:"xl/a.xml",text:'<!DOCTYPE x [<!ENTITY a "b">]><x>&a;</x>'}))));
test("truncated archive rejected",()=>check(()=>validateXlsxArchive(xlsx().subarray(0,-3))));
test("trailing archive bytes rejected",()=>check(()=>validateXlsxArchive(Buffer.concat([xlsx(),Buffer.from("extra")]))));
test("trailing bytes inside deflate stream rejected",()=>check(()=>validateXlsxArchive(xlsx({name:"xl/a.xml",text:"<x/>",trailing:true}))));
