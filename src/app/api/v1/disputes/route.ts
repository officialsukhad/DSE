import { disputesQuerySchema, type disputesResponseSchema } from "@/contracts/finance";
import { listDisputes } from "@/server/finance/disputes";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/disputes", async (request) => {
  const session = await requirePermission(request, "dispute.manage");
  const query = readQuery(request, disputesQuerySchema);
  return reply((await listDisputes(session, query)) satisfies z.infer<typeof disputesResponseSchema>, { session });
});
