import { localeQuerySchema } from "@/contracts/catalogue";
import { checkProgrammeRequestSchema, type Comparison } from "@/contracts/jupas";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody, readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { checkProgramme } from "@/server/planning/jupas";

export const POST = apiRoute("POST /api/v1/managed-jupas/[id]/check", async (request) => {
  const session = await requirePermission(request, "referenceData.edit", "referenceData.publish");
  const query = readQuery(request, localeQuerySchema);
  const body = await readBody(request, checkProgrammeRequestSchema);
  return reply((await checkProgramme(session, pathId(request, 1), body, query.locale)) satisfies Comparison["items"][number], { session });
});
