import { accessChangeRequestSchema, type accessChangeResponseSchema } from "@/contracts/operations";
import { apiRoute } from "@/server/http/api-route";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { changeAccess } from "@/server/operations/learners";
import type { z } from "zod";

export const POST = apiRoute("POST /api/v1/access-changes", async (request) => {
  const session = await requirePermission(request, "access.grant");
  const body = await readBody(request, accessChangeRequestSchema);
  return reply((await changeAccess(session, body)) satisfies z.infer<typeof accessChangeResponseSchema>, { session });
});
