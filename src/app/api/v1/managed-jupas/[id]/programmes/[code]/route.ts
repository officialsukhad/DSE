import { managedProgrammeSchema, type ManagedProgramme } from "@/contracts/jupas";
import { apiRoute } from "@/server/http/api-route";
import { pathId, pathPart } from "@/server/http/path";
import { readBody, readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { removeProgramme, removeProgrammeQuerySchema, saveProgramme } from "@/server/planning/jupas";

export const PUT = apiRoute("PUT /api/v1/managed-jupas/[id]/programmes/[code]", async (request) => {
  const session = await requirePermission(request, "referenceData.edit");
  const body = await readBody(request, managedProgrammeSchema);
  return reply((await saveProgramme(session, pathId(request, 2), pathPart(request), body)) satisfies ManagedProgramme, { session });
});

export const DELETE = apiRoute("DELETE /api/v1/managed-jupas/[id]/programmes/[code]", async (request) => {
  const session = await requirePermission(request, "referenceData.edit");
  const { revision } = readQuery(request, removeProgrammeQuerySchema);
  await removeProgramme(session, pathId(request, 2), pathPart(request), revision);
  return reply(null, { session });
});
