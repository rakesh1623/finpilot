import { withMultipart } from "../../middleware/multipart.middleware.js";
import { apiProtection as protection } from "../../middleware/api-protection.middleware.js";

import { Router } from "express";

import {
    authenticate,
} from "../../middleware/auth.middleware.js";

import {
    uploadTransactionFile,
} from "../../middleware/upload.middleware.js";

import {
    upload,
    getAll,
    getPreview,
    confirm,
    remove,
} from "./import.controller.js";

import {
    getReviews,
    updateReview,
    bulkUpdateReviews,
} from "./review/review.controller.js";

const router = Router();

router.use(authenticate, protection.user);

router.get(
    "/:batchId/reviews",
    getReviews
);

router.post(
    "/:batchId/reviews/bulk",
    bulkUpdateReviews
);

router.patch(
    "/:batchId/reviews/:rowId",
    updateReview
);

router.post(
    "/upload",
    protection.importMinute,
    protection.importHour,
    protection.importWork(withMultipart(uploadTransactionFile, upload))
);

router.get("/", getAll);

router.get("/:id", getPreview);

router.post("/:id/confirm", protection.confirm, protection.importWork(confirm));

router.delete("/:id", remove);

export default router;
