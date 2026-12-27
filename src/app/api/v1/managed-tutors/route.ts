import { pageQuerySchema } from "@/contracts/api";
import type { managedTutorsResponseSchema } from "@/contracts/operations";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { listTutors } from "@/server/operations/courses";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/managed-tutors", async (request) => {
  const session = await requirePermission(request, "role.grant", "earning.approve");
  const query = readQuery(request, pageQuerySchema);
  return reply((await listTutors(session, query)) satisfies z.infer<typeof managedTutorsResponseSchema>, { session });
});
