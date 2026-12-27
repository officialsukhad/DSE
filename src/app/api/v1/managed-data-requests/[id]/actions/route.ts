import { dataRequestActionSchema, type ManagedDataRequest } from "@/contracts/requests";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody, readIdempotencyKey } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { actOnDataRequest } from "@/server/operations/personal-data";

export const POST = apiRoute("POST /api/v1/managed-data-requests/[id]/actions", async (request) => {
  const session = await requirePermission(request, "dataRequest.manage");
  const key = readIdempotencyKey(request);
  const body = await readBody(request, dataRequestActionSchema);
  return reply((await actOnDataRequest(session, pathId(request, 1), body, key)) satisfies ManagedDataRequest, { session });
});
