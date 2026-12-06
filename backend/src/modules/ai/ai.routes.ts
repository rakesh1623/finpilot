import { apiProtection as protection } from "../../middleware/api-protection.middleware.js";

import { Router } from "express";

import { authenticate } from "../../middleware/auth.middleware.js";

import {
    chat,
    streamChat,
    getConversations,
    getConversation,
    updateConversation,
    removeConversation,
} from "./ai.controller.js";

const router = Router();

router.use(authenticate, protection.user);

router.post("/chat", protection.aiMinute, protection.aiHour, protection.aiWork(chat));

router.post("/chat/stream", protection.aiMinute, protection.aiHour, protection.aiWork(streamChat));

router.get("/conversations", getConversations);

router.route("/conversations/:id")
    .get(getConversation)
    .patch(updateConversation)
    .delete(removeConversation);

export default router;
