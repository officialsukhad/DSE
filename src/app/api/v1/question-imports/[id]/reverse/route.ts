import { reverseImportRequestSchema, type QuestionImport } from "@/contracts/assessment";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody, readIdempotencyKey } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { reverseImport } from "@/server/learning/imports";

export const POST = apiRoute("POST /api/v1/question-imports/[id]/reverse", async (request) => {
  const session = await requirePermission(request, "bankQuestion.import");
  const key = readIdempotencyKey(request);
  const { version } = await readBody(request, reverseImportRequestSchema);
  return reply((await reverseImport(session, pathId(request, 1), version, key)) satisfies QuestionImport, { session });
});
