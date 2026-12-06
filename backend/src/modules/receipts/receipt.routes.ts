import { withMultipart } from "../../middleware/multipart.middleware.js";
import { apiProtection as protection } from "../../middleware/api-protection.middleware.js";

import { Router } from "express";

import {
    authenticate,
} from "../../middleware/auth.middleware.js";

import {
    uploadReceiptImage,
} from "../../middleware/receipt-upload.middleware.js";

import {
    scan,
    getAll,
    getOne,
    update,
    confirm,
    remove,
} from "./receipt.controller.js";

const router = Router();

router.use(authenticate, protection.user);

router.post(
    "/scan",
    protection.receiptMinute,
    protection.receiptHour,
    protection.receiptWork(withMultipart(uploadReceiptImage, scan))
);

router.get("/", getAll);

router.get("/:id", getOne);

router.patch("/:id", update);

router.post("/:id/confirm", confirm);

router.delete("/:id", remove);

export default router;
