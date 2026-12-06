import { markRequestFailure } from "../../utils/privacy-log.js";
import { AI_DEADLINES, checkAIActive, withAIDeadline, withClientCancellation } from "../../lib/ai-request.js";

import { Request, Response } from "express";

import { askFinancialCopilot } from "./ai.service.js";

import {
  chatSchema,
  conversationIdSchema,
  updateConversationSchema,
  conversationQuerySchema,
  messageQuerySchema,
} from "./ai.validation.js";

import {
  listConversations,
  getConversationHistory,
  renameConversation,
  deleteConversation,
  getConversationContext
} from "./conversation.service.js";

import { createSSEStream } from "../../utils/sse.js";

import { AppError } from "../../utils/AppError.js";

import {
  streamFinancialCopilot,
} from "./ai.streaming.service.js";

export async function chat(
  req: Request,
  res: Response
) {
  const { message, conversationId } =
    chatSchema.parse(req.body);

  return withClientCancellation(res, async signal => {
    const result = await askFinancialCopilot(req.user!.userId, message, conversationId, signal);
    checkAIActive(signal);
    return res.status(200).json({ success: true, data: result });
  });
}

export async function getConversations(
  req: Request,
  res: Response
) {
  const { page, limit } =
    conversationQuerySchema.parse(req.query);

  const result = await listConversations(
    req.user!.userId,
    page,
    limit
  );

  return res.status(200).json({
    success: true,
    data: result,
  });
}

export async function getConversation(
  req: Request,
  res: Response
) {
  const conversationId =
    conversationIdSchema.parse(req.params.id);

  const { page, limit } =
    messageQuerySchema.parse(req.query);

  const result = await getConversationHistory(
    req.user!.userId,
    conversationId,
    page,
    limit
  );

  return res.status(200).json({
    success: true,
    data: result,
  });
}

export async function updateConversation(
  req: Request,
  res: Response
) {
  const conversationId =
    conversationIdSchema.parse(req.params.id);

  const { title } =
    updateConversationSchema.parse(req.body);

  const conversation = await renameConversation(
    req.user!.userId,
    conversationId,
    title
  );

  return res.status(200).json({
    success: true,
    message: "Conversation updated successfully",
    data: { conversation },
  });
}

export async function removeConversation(
  req: Request,
  res: Response
) {
  const conversationId =
    conversationIdSchema.parse(req.params.id);

  const result = await deleteConversation(
    req.user!.userId,
    conversationId
  );

  return res.status(200).json({
    success: true,
    message: "Conversation deleted successfully",
    data: result,
  });
}


export async function streamChat(
  req: Request,
  res: Response
) {
  const { message, conversationId } =
    chatSchema.parse(req.body);

  const userId = req.user!.userId;

  return withClientCancellation(res, async clientSignal => {
    let sse: ReturnType<typeof createSSEStream> | undefined;
    try {
      await withAIDeadline(AI_DEADLINES.copilotMs, clientSignal, async signal => {
        // Ownership must be validated before sending SSE headers.
        const history = conversationId ? await getConversationContext(userId, conversationId) : [];
        checkAIActive(signal);
        sse = createSSEStream(res);
        await streamFinancialCopilot({
          userId, message, conversationId, history, signal,
          send: sse.send,
        });
      });
    } catch (error) {
      if (clientSignal.aborted || res.destroyed) return;
      if (!sse) throw error;
      markRequestFailure(error instanceof AppError ? error.statusCode : 500);
      sse.send("error", {
        statusCode: error instanceof AppError ? error.statusCode : 500,
        message: error instanceof AppError ? error.message : "Unable to complete AI response",
      });
    } finally {
      sse?.close();
    }
  });
}
