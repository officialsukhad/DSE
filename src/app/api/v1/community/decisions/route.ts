import { pageQuerySchema } from "@/contracts/api";
import type { decisionsResponseSchema } from "@/contracts/community";
import { listDecisions } from "@/server/community/community";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requireReady } from "@/server/identity/session";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/community/decisions", async (request) => {
  const session = await requireReady(request);
  const query = readQuery(request, pageQuerySchema);
  return reply((await listDecisions(session, query)) satisfies z.infer<typeof decisionsResponseSchema>, { session });
});
