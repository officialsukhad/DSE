import type { ManagedDataRequest } from "@/contracts/requests";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { readDataRequest } from "@/server/operations/personal-data";

export const GET = apiRoute("GET /api/v1/managed-data-requests/[id]", async (request) => {
  const session = await requirePermission(request, "dataRequest.manage");
  return reply((await readDataRequest(session, pathId(request))) satisfies ManagedDataRequest, { session });
});
