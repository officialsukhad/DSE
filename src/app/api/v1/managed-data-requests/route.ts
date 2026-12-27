import { managedDataRequestsQuerySchema, type managedDataRequestsResponseSchema } from "@/contracts/requests";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { listManagedDataRequests } from "@/server/operations/personal-data";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/managed-data-requests", async (request) => {
  const session = await requirePermission(request, "dataRequest.manage");
  const query = readQuery(request, managedDataRequestsQuerySchema);
  return reply((await listManagedDataRequests(session, query)) satisfies z.infer<typeof managedDataRequestsResponseSchema>, { session });
});
