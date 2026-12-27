import { earningsQuerySchema, type earningsResponseSchema } from "@/contracts/finance";
import { listMyEarnings } from "@/server/finance/earnings";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/my-earnings", async (request) => {
  const session = await requirePermission(request, "course.create");
  const query = readQuery(request, earningsQuerySchema);
  return reply((await listMyEarnings(session, query)) satisfies z.infer<typeof earningsResponseSchema>, { session });
});
