import { casesQuerySchema, type moderationCasesResponseSchema } from "@/contracts/community";
import { listCases } from "@/server/community/moderation";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/moderation-cases", async (request) => {
  const session = await requirePermission(request, "community.moderate");
  const query = readQuery(request, casesQuerySchema);
  return reply((await listCases(session, query)) satisfies z.infer<typeof moderationCasesResponseSchema>, { session });
});
