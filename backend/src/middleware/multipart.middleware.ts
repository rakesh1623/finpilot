import type { Request, Response, RequestHandler } from "express";
import multer from "multer";
import { AppError } from "../utils/AppError.js";
import { MAX_MULTIPART_BYTES, MAX_UPLOAD_BYTES } from "../utils/upload-policy.js";

type Handler = (req: Request, res: Response) => unknown | Promise<unknown>;

// Invoke INSIDE the existing WorkGate, so buffering and processing share a lease.
export function withMultipart(parser: RequestHandler, handler: Handler): Handler {
    return async (req, res) => {
        if (req.aborted || res.destroyed) return;
        if (!req.is("multipart/form-data")) throw new AppError(415, "Expected multipart/form-data");
        const encoding = req.get("content-encoding");
        if (encoding && encoding.toLowerCase() !== "identity") throw new AppError(415, "Unsupported upload encoding");
        const length = req.get("content-length");
        if (length && Number(length) > MAX_MULTIPART_BYTES) throw new AppError(413, "Upload exceeds the allowed request size");
        try {
            await new Promise<void>((resolve, reject) => {
                let settled = false;
                const finish = (error?: unknown) => {
                    if (settled) return;
                    settled = true;
                    req.off("aborted", abort);
                    res.off("close", abort);
                    if (error) reject(error); else resolve();
                };
                const abort = () => finish(new AppError(400, "Upload interrupted"));
                req.once("aborted", abort);
                res.once("close", abort);
                try { parser(req, res, finish); } catch (error) { finish(error); }
            });
            if (req.aborted || res.destroyed) return;
            if (!req.file) throw new AppError(400, "Exactly one file is required");
            if (req.file.size > MAX_UPLOAD_BYTES) throw new AppError(413, "File exceeds the maximum allowed size of 5 MB");
            await handler(req, res);
        } catch (error) {
            if (req.aborted || res.destroyed) return;
            throw error;
        } finally {
            // Drop the request's reference. This is not a guarantee of memory erasure.
            delete req.file;
        }
    };
}

export function singleUpload(filter: NonNullable<multer.Options["fileFilter"]>) {
    const parse = multer({
        storage: multer.memoryStorage(), limits: {
            fileSize: MAX_UPLOAD_BYTES + 1, files: 1, fields: 0, parts: 2,
            fieldNameSize: 32, fieldSize: 256, headerPairs: 32,
        }, fileFilter: filter
    }).single("file");
    const safeParse: RequestHandler = (req, res, next) => {
        parse(req, res, (error: unknown) => {
            if (!error || error instanceof AppError || error instanceof multer.MulterError) return next(error);
            next(new AppError(400, "Invalid multipart upload"));
        });
    };
    return safeParse;
}
