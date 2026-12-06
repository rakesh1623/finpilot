import { apiProtection as protection } from "../../middleware/api-protection.middleware.js";
import { Router } from "express";

import {
    register,
    login,
    getMe,
    logout,
    logoutAll,

} from "./auth.controller.js";

import { authenticate } from "../../middleware/auth.middleware.js";

const router = Router();

router.post("/register", protection.authIp, protection.authEmail, protection.authWork(register));
router.post("/login", protection.authIp, protection.authEmail, protection.authWork(login));
router.get("/me", authenticate, protection.user, getMe);
router.post("/logout", logout);
router.post("/logout-all", authenticate, protection.user, logoutAll);

export default router;
