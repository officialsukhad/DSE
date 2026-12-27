import { commitImportRequestSchema, type QuestionImport } from "@/contracts/assessment";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody, readIdempotencyKey } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { commitImport } from "@/server/learning/imports";

export const POST = apiRoute("POST /api/v1/question-imports/[id]/commit", async (request) => {
  const session = await requirePermission(request, "bankQuestion.import");
  const key = readIdempotencyKey(request);
  const body = await readBody(request, commitImportRequestSchema);
  return reply((await commitImport(session, pathId(request, 1), body, key)) satisfies QuestionImport, { session });
});
