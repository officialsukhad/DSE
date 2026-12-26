import { questionActionRequestSchema, type BankQuestion } from "@/contracts/assessment";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody, readIdempotencyKey } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { actOnQuestion } from "@/server/learning/questions";

export const POST = apiRoute("POST /api/v1/bank-questions/[id]/actions", async (request) => {
  const session = await requirePermission(request, "bankQuestion.edit");
  const key = readIdempotencyKey(request);
  const body = await readBody(request, questionActionRequestSchema);
  return reply((await actOnQuestion(session, pathId(request, 1), body, key)) satisfies BankQuestion, { session });
});
