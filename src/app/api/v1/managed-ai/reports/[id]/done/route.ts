import { finishAiReportRequestSchema } from "@/contracts/assistant";
import { finishAiReport } from "@/server/ai/managed";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";

export const POST = apiRoute("POST /api/v1/managed-ai/reports/[id]/done", async (request) => {
  const session = await requirePermission(request, "setting.edit");
  const body = await readBody(request, finishAiReportRequestSchema);
  await finishAiReport(session, pathId(request, 1), body);
  return reply(null, { session });
});
