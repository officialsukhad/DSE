import { pageQuerySchema } from "@/contracts/api";
import type { pilotLearnersResponseSchema } from "@/contracts/launch";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { listLearners } from "@/server/launch/launch";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/pilot-learners", async (request) => {
  const session = await requirePermission(request, "setting.edit");
  const query = readQuery(request, pageQuerySchema);
  return reply((await listLearners(session, query)) satisfies z.infer<typeof pilotLearnersResponseSchema>, { session });
});
