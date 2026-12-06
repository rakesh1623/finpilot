import { singleUpload } from "./multipart.middleware.js";
import { AppError } from "../utils/AppError.js";

export const uploadReceiptImage = singleUpload((_req, file, callback) => {
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.mimetype)) return callback(new AppError(400, "Only JPEG, PNG and WebP images are supported"));
    callback(null, true);
});
