import { membershipRequestSchema } from "@/contracts/community";
import { saveMembership } from "@/server/community/community";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requireReady } from "@/server/identity/session";

export const PUT = apiRoute("PUT /api/v1/community/boards/[id]/membership", async (request) => {
  const session = await requireReady(request);
  const body = await readBody(request, membershipRequestSchema);
  await saveMembership(session, pathId(request, 1), body.isMember);
  return reply(null, { session });
});
