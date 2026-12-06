import path from "node:path";
import { inflateRawSync } from "node:zlib";
import { AppError } from "./AppError.js";

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
export const MAX_MULTIPART_BYTES = MAX_UPLOAD_BYTES + 64 * 1024;
const MAX_ZIP_ENTRIES = 128;
const MAX_ZIP_ENTRY_BYTES = 8 * 1024 * 1024;
const MAX_ZIP_TOTAL_BYTES = 24 * 1024 * 1024;
const decoder = new TextDecoder("utf-8", { fatal: true });
const invalid = () => new AppError(400, "Invalid or unsupported file content");
const tooLarge = () => new AppError(413, "Document exceeds supported processing limits");

export function requireUploadSize(buffer: Buffer) {
    if (!buffer.length) throw invalid();
    if (buffer.length > MAX_UPLOAD_BYTES) throw tooLarge();
}
export function importExtension(filename: string): ".csv" | ".xls" | ".xlsx" | ".pdf" {
    const ext = path.extname(filename).toLowerCase();
    if (ext === ".csv" || ext === ".xls" || ext === ".xlsx" || ext === ".pdf") return ext;
    throw new AppError(400, "Only CSV, XLS, XLSX and PDF files are supported");
}
export function receiptFormat(buffer: Buffer): "jpeg" | "png" | "webp" {
    requireUploadSize(buffer);
    if (buffer.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return "jpeg";
    if (buffer.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))) return "png";
    if (buffer.length >= 12 && buffer.subarray(0, 4).equals(Buffer.from("RIFF")) && buffer.subarray(8, 12).equals(Buffer.from("WEBP"))) return "webp";
    throw invalid();
}
export function receiptFilename(buffer: Buffer, mime: string) {
    const format = receiptFormat(buffer);
    if (mime !== `image/${format}`) throw new AppError(400, "Image content does not match its declared type");
    return `receipt.${format === "jpeg" ? "jpg" : format}`;
}
export function validateCsv(buffer: Buffer) {
    requireUploadSize(buffer);
    let value: string;
    try { value = decoder.decode(buffer); } catch { throw invalid(); }
    // CSV is UTF-8 text, not a renamed binary document. Allow tabs and line breaks.
    if (!value.trim() || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value) || /^\s*(?:%PDF-|<\?xml|<!DOCTYPE|<html\b)/i.test(value)) throw invalid();
}
export function validateImportSignature(extension: string, buffer: Buffer) {
    requireUploadSize(buffer);
    switch (extension) {
        case ".csv": validateCsv(buffer); return;
        case ".pdf": if (buffer.subarray(0, 5).equals(Buffer.from("%PDF-"))) return; break;
        case ".xls": if (buffer.subarray(0, 8).equals(Buffer.from("d0cf11e0a1b11ae1", "hex"))) return; break;
        case ".xlsx": if (buffer.subarray(0, 4).equals(Buffer.from("504b0304", "hex"))) return; break;
    }
    throw invalid();
}

// Narrow ZIP profile for ordinary OOXML workbooks. Reject split/ZIP64/encrypted
// archives, duplicate paths, conflicting headers and unsupported compression.
// Inflate every entry with a hard output cap before handing it to spreadsheet parsers.
const crcTable = Array.from({ length: 256 }, (_, n) => {
    for (let i = 0; i < 8; i++) n = (n & 1) ? (0xedb88320 ^ (n >>> 1)) : n >>> 1;
    return n >>> 0;
});
function crc32(bytes: Buffer) {
    let crc = 0xffffffff;
    for (const b of bytes) crc = crcTable[(crc ^ b) & 255] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
}
function requireExtra(buffer: Buffer, start: number, end: number) {
    for (let p = start; p < end;) {
        if (p + 4 > end) throw invalid();
        const id = buffer.readUInt16LE(p), size = buffer.readUInt16LE(p + 2);
        p += 4;
        // ZIP64 and alternate Unicode filenames can change parser interpretation.
        if (id === 1 || id === 0x7075 || p + size > end) throw invalid();
        p += size;
    }
}
export function validateXlsxArchive(buffer: Buffer) {
    validateImportSignature(".xlsx", buffer);
    const u16 = (p: number) => buffer.readUInt16LE(p);
    const u32 = (p: number) => buffer.readUInt32LE(p);
    try {
        let end = -1;
        for (let p = buffer.length - 22; p >= Math.max(0, buffer.length - 65557); p--) {
            if (u32(p) === 0x06054b50 && p + 22 + u16(p + 20) === buffer.length) { end = p; break; }
        }
        if (end < 0 || u16(end + 4) || u16(end + 6)) throw invalid();
        const count = u16(end + 10), central = u32(end + 16), centralSize = u32(end + 12);
        if (!count || count !== u16(end + 8) || central + centralSize !== end) throw invalid();
        if (count > MAX_ZIP_ENTRIES) throw tooLarge();
        const names = new Set<string>();
        const spans: { start: number; end: number }[] = [];
        let total = 0, p = central;
        for (let i = 0; i < count; i++) {
            if (p + 46 > end || u32(p) !== 0x02014b50) throw invalid();
            const flags = u16(p + 8), method = u16(p + 10), crc = u32(p + 16), compressed = u32(p + 20), size = u32(p + 24);
            const nameLen = u16(p + 28), extraLen = u16(p + 30), commentLen = u16(p + 32), local = u32(p + 42);
            const next = p + 46 + nameLen + extraLen + commentLen;
            if (!nameLen || nameLen > 240 || next > end || u16(p + 34) || (flags & ~0x080e) || ![0, 8].includes(method)) throw invalid();
            const nameBytes = buffer.subarray(p + 46, p + 46 + nameLen);
            const name = decoder.decode(nameBytes);
            const key = name.toLowerCase();
            if (!/^[A-Za-z0-9_./\[\] -]+$/.test(name) || name.startsWith("/") || name.split("/").some((s, j, all) => s === ".." || s === "." || (!s && j !== all.length - 1)) || names.has(key)) throw invalid();
            if (/vbaproject|macrosheets|activex|embeddings/i.test(name)) throw invalid();
            names.add(key);
            requireExtra(buffer, p + 46 + nameLen, p + 46 + nameLen + extraLen);
            total += size;
            if (size > MAX_ZIP_ENTRY_BYTES || total > MAX_ZIP_TOTAL_BYTES) throw tooLarge();
            if (local + 30 > central || u32(local) !== 0x04034b50 || u16(local + 6) !== flags || u16(local + 8) !== method) throw invalid();
            const localNameLen = u16(local + 26), localExtraLen = u16(local + 28);
            const dataStart = local + 30 + localNameLen + localExtraLen, dataEnd = dataStart + compressed;
            if (dataEnd > central || localNameLen !== nameLen || !buffer.subarray(local + 30, local + 30 + localNameLen).equals(nameBytes)) throw invalid();
            requireExtra(buffer, local + 30 + localNameLen, dataStart);
            const localValues = [u32(local + 14), u32(local + 18), u32(local + 22)];
            const values = [crc, compressed, size];
            let spanEnd = dataEnd;
            if (flags & 8) {
                if (!localValues.every((v, j) => v === 0 || v === values[j])) throw invalid();
                if (spanEnd + 4 <= central && u32(spanEnd) === 0x08074b50) spanEnd += 4;
                if (spanEnd + 12 > central || !values.every((v, j) => u32(spanEnd + 4 * j) === v)) throw invalid();
                spanEnd += 12;
            } else if (!localValues.every((v, j) => v === values[j])) throw invalid();
            spans.push({ start: local, end: spanEnd });
            const payload = buffer.subarray(dataStart, dataEnd);
            // maxOutputLength is at least 1 even for empty entries.
            let expanded = payload;
            if (method === 8) {
                // Node's info:true returns the consumed input count; reject hidden trailing streams.
                const result = inflateRawSync(payload, { maxOutputLength: Math.max(1, size), info: true }) as unknown as { buffer: Buffer; engine: { bytesWritten: number } };
                if (result.engine.bytesWritten !== payload.length) throw invalid();
                expanded = result.buffer;
            }
            if (expanded.length !== size || crc32(expanded) !== crc) throw invalid();
            if (key.endsWith(".xml") || key.endsWith(".rels")) {
                const xml = decoder.decode(expanded);
                if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(xml) || /<!\s*(?:DOCTYPE|ENTITY)\b/i.test(xml)) throw invalid();
            }
            p = next;
        }
        spans.sort((a, b) => a.start - b.start);
        let cursor = 0;
        for (const span of spans) { if (span.start !== cursor) throw invalid(); cursor = span.end; }
        if (cursor !== central || p !== end || !names.has("[content_types].xml") || !names.has("xl/workbook.xml") || !names.has("_rels/.rels")) throw invalid();
    } catch (error) {
        if (error instanceof AppError) throw error;
        throw invalid();
    }
}
