import type { managedProgrammesResponseSchema } from "@/contracts/jupas";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { listManagedProgrammes, managedProgrammesQuerySchema } from "@/server/planning/jupas";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/managed-jupas/[id]/programmes", async (request) => {
  const session = await requirePermission(request, "referenceData.edit", "referenceData.publish");
  const query = readQuery(request, managedProgrammesQuerySchema);
  return reply((await listManagedProgrammes(session, pathId(request, 1), query)) satisfies z.infer<typeof managedProgrammesResponseSchema>, { session });
});
