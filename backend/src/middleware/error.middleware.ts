import { markRequestFailure } from "../utils/privacy-log.js";

import { Request, Response, NextFunction } from "express";
import { ZodError } from "zod";
import { AppError } from "../utils/AppError.js";
import multer from "multer";

export function errorHandler(
    err: unknown,
    req: Request,
    res: Response,
    next: NextFunction
) {
    if (res.headersSent) {
        markRequestFailure(500);
        // Do not forward a raw provider/parser error to Express default logging.
        return next(new Error("Request failed after response started"));
    }

    // body-parser errors can carry the original private request body. Never log it.
    if (typeof err === "object" && err !== null && "type" in err) {
        if (err.type === "entity.too.large") {
            return res.status(413).json({ success: false, message: "Request body exceeds the allowed size" });
        }
        if (err.type === "entity.parse.failed" || err.type === "request.size.invalid" || err.type === "request.aborted") {
            return res.status(400).json({ success: false, message: "Invalid request body" });
        }
        if (err.type === "encoding.unsupported" || err.type === "charset.unsupported") {
            return res.status(415).json({ success: false, message: "Unsupported request encoding" });
        }
    }

    if (err instanceof multer.MulterError) {
        const statusCode =
            err.code === "LIMIT_FILE_SIZE"
                ? 413
                : 400;

        res.status(statusCode).json({
            success: false,

            message:
                err.code === "LIMIT_FILE_SIZE"
                    ? "File exceeds the maximum allowed size of 5 MB"
                    : "Invalid multipart upload",
        });

        return;
    }


    if (err instanceof ZodError) {
        return res.status(400).json({
            success: false,
            message: "Validation failed",
            errors: err.issues.map((issue) => ({
                field: issue.path.join("."),
                message: issue.message,
            })),
        });
    }

    if (err instanceof AppError) {
        return res.status(err.statusCode).json({
            success: false,
            message: err.message,
        });
    }

    return res.status(500).json({
        success: false,
        message: "Internal server error",
    });
}
