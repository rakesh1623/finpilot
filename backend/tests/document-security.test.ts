import { test } from "node:test";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import { utils, write } from "xlsx";
import sharp from "sharp";
import { AppError } from "../src/utils/AppError.js";
import { readSpreadsheet } from "../src/modules/imports/spreadsheet/spreadsheet.reader.js";
import { parseTransactionFile } from "../src/modules/imports/import.parser.js";
import { prepareReceiptImage } from "../src/modules/receipts/receipt.image.js";
import { validateXlsxArchive } from "../src/utils/upload-policy.js";
const headers=["date","description","amount","type","currency"];
function workbook(rows: unknown[][], type: "xlsx"|"biff8"="xlsx") {
    const wb=utils.book_new();utils.book_append_sheet(wb,utils.aoa_to_sheet(rows),"Transactions");return Buffer.from(write(wb,{type:"buffer",bookType:type,compression:true}));
}
test("SheetJS-generated compressed XLSX remains compatible",async()=>{const b=workbook([headers,["2026-12-01","synthetic",10.25,"EXPENSE","INR"]]);validateXlsxArchive(b);const rows=await parseTransactionFile("test.xlsx",b);assert.equal(rows.length,1);assert.equal(rows[0].rawData.amount,"10.25");assert.equal(rows[0].rowNumber,2);});
test("ExcelJS-generated XLSX with native date remains compatible",async()=>{const w=new ExcelJS.Workbook();const s=w.addWorksheet("Transactions");s.addRow(headers);s.addRow([new Date("2026-12-01T00:00:00Z"),"synthetic",10.25,"EXPENSE","INR"]);const b=Buffer.from(await w.xlsx.writeBuffer());validateXlsxArchive(b);const rows=await parseTransactionFile("test.xlsx",b);assert.equal(rows[0].rawData.date,"2026-12-01");});
test("legacy XLS remains readable",()=>{const b=workbook([headers,["2026-12-01","synthetic",10.25,"EXPENSE","INR"]],"biff8");assert.equal(readSpreadsheet("test.xls",b).rows.length,2);});
test("CSV row limit rejects before returning records",()=>assert.throws(()=>readSpreadsheet("test.csv",Buffer.from("date,description\n"+"2026-12-01,synthetic\n".repeat(1201))),AppError));
test("CSV column limit rejects",()=>assert.throws(()=>readSpreadsheet("test.csv",Buffer.from(Array(31).fill("x").join(","))),AppError));
test("formula in canonical XLSX row is not accepted as a cached amount",async()=>{const w=new ExcelJS.Workbook();const s=w.addWorksheet("Transactions");s.addRow(headers);s.addRow(["2026-12-01","synthetic",{formula:"5+5",result:10},"EXPENSE","INR"]);const rows=await parseTransactionFile("test.xlsx",Buffer.from(await w.xlsx.writeBuffer()));assert.equal(rows[0].rawData.amount,"");});
test("valid PNG receipt becomes JPEG without metadata",async()=>{const png=await sharp({create:{width:20,height:20,channels:3,background:"white"}}).png().toBuffer();const result=await prepareReceiptImage(png);const metadata=await sharp(result.buffer).metadata();assert.equal(metadata.format,"jpeg");assert.equal(metadata.exif,undefined);assert.equal(result.imageHash.length,64);});
test("signature alone cannot make corrupted image valid",async()=>{await assert.rejects(prepareReceiptImage(Buffer.from("89504e470d0a1a0a","hex")),AppError);});

// Minimal synthetic one-page PDF, with no personal data or external resources.
function pdfFixture() {
    const stream="BT /F1 12 Tf 20 100 Td (Synthetic receipt) Tj ET";
    const objects=["<< /Type /Catalog /Pages 2 0 R >>","<< /Type /Pages /Kids [3 0 R] /Count 1 >>","<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>","<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",`<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`];
    let pdf="%PDF-1.4\n";const offsets=[0];objects.forEach((o,i)=>{offsets.push(Buffer.byteLength(pdf));pdf+=`${i+1} 0 obj\n${o}\nendobj\n`;});const xref=Buffer.byteLength(pdf);pdf+=`xref\n0 ${offsets.length}\n0000000000 65535 f \n`+offsets.slice(1).map(o=>`${String(o).padStart(10,"0")} 00000 n \n`).join("")+`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;return Buffer.from(pdf);
}
test("PDF streaming reader preserves extractable text",async()=>{const {readPdf,getLineText}=await import("../src/modules/imports/pdf/pdf.reader.js");const pages=await readPdf(pdfFixture());assert.equal(pages.length,1);assert.match(pages[0].lines.map(getLineText).join(" "),/Synthetic receipt/);});
test("malformed PDF fails safely",async()=>{const {readPdf}=await import("../src/modules/imports/pdf/pdf.reader.js");await assert.rejects(readPdf(Buffer.from("%PDF-1.7\ninvalid")),AppError);});
