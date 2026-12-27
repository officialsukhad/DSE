import type { QuestionImport } from "@/contracts/assessment";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { readImport } from "@/server/learning/imports";

export const GET = apiRoute("GET /api/v1/question-imports/[id]", async (request) => {
  const session = await requirePermission(request, "bankQuestion.import");
  return reply((await readImport(session, pathId(request))) satisfies QuestionImport, { session });
});
