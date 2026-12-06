import { singleUpload } from "./multipart.middleware.js";
import { importExtension } from "../utils/upload-policy.js";

export const uploadTransactionFile = singleUpload((_req, file, callback) => {
    try { importExtension(file.originalname); } catch (error) { return callback(error as Error); }
    callback(null, true);
});
