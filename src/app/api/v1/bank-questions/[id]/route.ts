import { saveQuestionRequestSchema, type BankQuestion } from "@/contracts/assessment";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { readQuestion, saveQuestion } from "@/server/learning/questions";

export const GET = apiRoute("GET /api/v1/bank-questions/[id]", async (request) => {
  const session = await requirePermission(request, "bankQuestion.edit");
  return reply((await readQuestion(session, pathId(request))) satisfies BankQuestion, { session });
});

export const PUT = apiRoute("PUT /api/v1/bank-questions/[id]", async (request) => {
  const session = await requirePermission(request, "bankQuestion.edit");
  const body = await readBody(request, saveQuestionRequestSchema, { maximumBytes: 256 * 1024 });
  return reply((await saveQuestion(session, pathId(request), body)) satisfies BankQuestion, { session });
});
