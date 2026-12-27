import {
  bankQuestionsQuerySchema, createQuestionRequestSchema, type BankQuestion, type bankQuestionsResponseSchema,
} from "@/contracts/assessment";
import { apiRoute } from "@/server/http/api-route";
import { readBody, readIdempotencyKey, readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { createQuestion, listQuestions } from "@/server/learning/questions";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/bank-questions", async (request) => {
  const session = await requirePermission(request, "bankQuestion.edit");
  const questions = await listQuestions(session, readQuery(request, bankQuestionsQuerySchema));
  return reply(questions satisfies z.infer<typeof bankQuestionsResponseSchema>, { session });
});

export const POST = apiRoute("POST /api/v1/bank-questions", async (request) => {
  const session = await requirePermission(request, "bankQuestion.edit");
  const key = readIdempotencyKey(request);
  const { content } = await readBody(request, createQuestionRequestSchema, { maximumBytes: 256 * 1024 });
  return reply((await createQuestion(session, content, key)) satisfies BankQuestion, { status: 201, session });
});
