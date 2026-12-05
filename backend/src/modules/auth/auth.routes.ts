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

router.post("/register", register);
router.post("/login", login);
router.get("/me", authenticate, getMe);
router.post("/logout", logout);
router.post("/logout-all", authenticate, logoutAll);

export default router;
