import { learnersQuerySchema, type learnersResponseSchema } from "@/contracts/operations";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { limitUses } from "@/server/limits/attempts";
import { staffSearches } from "@/server/limits/limits";
import { listLearners } from "@/server/operations/learners";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/learners", async (request) => {
  const session = await requirePermission(request, "learner.view");
  const query = readQuery(request, learnersQuerySchema);
  return reply((await limitUses(staffSearches(session.personId), () => listLearners(session, query))) satisfies z.infer<typeof learnersResponseSchema>, { session });
});
