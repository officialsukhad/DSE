import { retentionQuerySchema, type retentionResponseSchema } from "@/contracts/requests";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { listRetention } from "@/server/operations/personal-data";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/retention", async (request) => {
  const session = await requirePermission(request, "dataRequest.manage");
  const query = readQuery(request, retentionQuerySchema);
  return reply((await listRetention(session, query)) satisfies z.infer<typeof retentionResponseSchema>, { session });
});
