import { pageQuerySchema } from "@/contracts/api";
import type { courseInvitationsResponseSchema } from "@/contracts/group-orders";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { listInvitations } from "@/server/finance/group-orders";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/course-invitations", async (request) => {
  const session = await requireStudent(request);
  const query = readQuery(request, pageQuerySchema);
  return reply((await listInvitations(session, query)) satisfies z.infer<typeof courseInvitationsResponseSchema>, { session });
});
