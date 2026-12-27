import { enrolmentsQuerySchema, type enrolmentsResponseSchema } from "@/contracts/operations";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { listEnrolments } from "@/server/operations/learners";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/enrolments", async (request) => {
  const session = await requirePermission(request, "access.grant");
  const query = readQuery(request, enrolmentsQuerySchema);
  return reply((await listEnrolments(session, query)) satisfies z.infer<typeof enrolmentsResponseSchema>, { session });
});
